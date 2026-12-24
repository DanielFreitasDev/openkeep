import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { zInstanceMeta } from '@openkeep/shared';
import fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Auth } from './auth/auth.js';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { createErrorReporter, NO_REPORTER } from './lib/error-reporting.js';
import { buildLogger } from './lib/logger.js';
import { createMetrics } from './lib/metrics.js';
import type { Storage } from './lib/storage.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { getInstanceSettings } from './modules/admin/service.js';
import {
  dropOwnerEmbeddings,
  type EnqueueAiIndex,
  noteIdToReindex,
} from './modules/ai/indexing.js';
import { registerAiRoutes } from './modules/ai/routes.js';
import { AiService } from './modules/ai/service.js';
import { registerApiTokenRoutes } from './modules/api-tokens/routes.js';
import { registerAttachmentRoutes } from './modules/attachments/routes.js';
import { registerCalendarRoutes } from './modules/calendar/routes.js';
import { registerErrorReportRoutes } from './modules/error-reports/routes.js';
import { routeGoogleTo } from './modules/google/http.js';
import { registerGoogleRoutes } from './modules/google/routes.js';
import { type EnqueueGoogleTasksSync, googleTasksMirror } from './modules/google/tasks.js';
import { registerImportExportRoutes } from './modules/import-export/routes.js';
import { registerInboundEmailRoutes } from './modules/inbound-email/routes.js';
import { registerItemRoutes } from './modules/items/routes.js';
import { registerLabelRoutes } from './modules/labels/routes.js';
import { registerLinkPreviewRoutes } from './modules/link-preview/routes.js';
import { NO_ENGINES } from './modules/media-text/engines.js';
import { registerMediaTextRoutes } from './modules/media-text/routes.js';
import type { MediaText } from './modules/media-text/service.js';
import { registerNotesRoutes } from './modules/notes/routes.js';
import { registerOAuthRoutes } from './modules/oauth/routes.js';
import { registerProtectionRoutes } from './modules/protection/routes.js';
import { registerReminderRoutes } from './modules/reminders/routes.js';
import { registerSearchRoutes } from './modules/search/routes.js';
import { registerSettingsRoutes } from './modules/settings/routes.js';
import type { EnqueueShareEmail } from './modules/sharing/email.js';
import { registerSharingRoutes } from './modules/sharing/routes.js';
import type { EnqueueWebhook } from './modules/webhooks/dispatcher.js';
import { WebhookDispatcher } from './modules/webhooks/dispatcher.js';
import { registerWebhookRoutes } from './modules/webhooks/routes.js';
import { registerAuth } from './plugins/auth.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerMcp } from './plugins/mcp.js';
import { registerMetrics } from './plugins/metrics.js';
import { registerApiCsp, registerOriginCheck } from './plugins/security.js';
import { findWebDist, registerSpa, spaFallback } from './plugins/static.js';
import { registerSwagger } from './plugins/swagger.js';
import { Realtime } from './realtime/registry.js';
import { registerWs } from './realtime/ws.js';

export interface AppDeps {
  db: Db;
  pool: { query: (sql: string) => Promise<unknown> };
  auth: Auth;
  storage: Storage;
  /** Enqueue a link-preview fetch (pg-boss in prod; direct in tests). */
  enqueueLinkPreview?: (url: string, requestedBy: string) => Promise<void>;
  /** Enqueue an import/export job (pg-boss in prod; direct in tests). */
  enqueueJob?: (queue: 'import-takeout' | 'export-user-data', jobId: string) => Promise<void>;
  /** Enqueue one webhook delivery (pg-boss in prod; direct in tests). */
  enqueueWebhook?: EnqueueWebhook;
  /** Enqueue one Google Tasks reconciliation (pg-boss in prod; direct in tests). */
  enqueueGoogleTasksSync?: EnqueueGoogleTasksSync;
  /** In-process realtime registry (created here when absent). */
  realtime?: Realtime;
  /**
   * OCR and transcription engines, and the queue that feeds them (pg-boss in
   * prod). Absent means this instance reads no media.
   */
  mediaText?: MediaText;
  /** The AI gateway; built from `config.ai` when absent (tests inject a fake provider). */
  ai?: AiService;
  /** Enqueue a (re-)embedding of one note or a sweep (pg-boss in prod; direct in tests). */
  enqueueAiIndex?: EnqueueAiIndex;
  /**
   * Enqueue the "Note shared with you" email (pg-boss in prod; direct in
   * tests). Absent — no SMTP configured — means no mail is ever sent.
   */
  enqueueShareEmail?: EnqueueShareEmail;
}

export type App = Awaited<ReturnType<typeof buildApp>>;

export async function buildApp(config: Config, deps: AppDeps) {
  const app = fastify({
    loggerInstance: buildLogger(config),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  // Nothing exists unless the operator named an endpoint: with no DSN this is
  // the do-nothing reporter and no request is ever made.
  const errorReporter = config.errorReporting
    ? createErrorReporter(config.errorReporting, {
        environment: config.NODE_ENV,
        onFailure: (reason) => app.log.warn({ reason }, 'error reporting endpoint unreachable'),
      })
    : NO_REPORTER;
  app.decorate('errorReporter', errorReporter);

  // Test seam only (loadConfig refuses it in production): Google is a fake.
  if (config.GOOGLE_TEST_ORIGIN) routeGoogleTo(config.GOOGLE_TEST_ORIGIN);

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // Resolved before the error handler because the single not-found handler
  // (one per prefix in Fastify) must know whether to fall back to the SPA.
  const spaDist = config.isProd ? findWebDist() : null;
  registerErrorHandler(app, spaDist ? { spaFallback } : {});

  await app.register(helmet, {
    // The strict CSP is applied when the built SPA is served (production);
    // dev keeps Swagger UI and Vite happy.
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });

  registerOriginCheck(app, config);
  registerApiCsp(app);
  // Before the routes it measures: the onResponse hook must be in place when
  // the first request lands.
  const metrics = config.METRICS_ENABLED ? createMetrics() : undefined;
  await app.register(rateLimit, { global: false });
  const realtime = deps.realtime ?? new Realtime();
  const mediaText: MediaText = deps.mediaText ?? { engines: NO_ENGINES, enqueue: async () => {} };
  const ai = deps.ai ?? (config.ai ? AiService.fromConfig(config.ai, app.log) : undefined);
  app.decorate('realtime', realtime);
  app.decorate('metrics', metrics);
  app.decorate('ai', ai);
  if (metrics) registerMetrics(app, config, metrics, () => realtime.connectionCount());
  await registerWs(app, config, deps.auth, realtime);
  await registerSwagger(app, config.isDev);
  await registerAuth(app, config, deps.auth, deps.db);

  app.get(
    '/api/healthz',
    { schema: { tags: ['meta'], response: { 200: z.object({ status: z.string() }) } } },
    async () => ({ status: 'ok' }),
  );

  app.get(
    '/api/readyz',
    {
      schema: {
        tags: ['meta'],
        response: {
          200: z.object({ status: z.string() }),
          503: z.object({ status: z.string() }),
        },
      },
    },
    async (_req, reply) => {
      try {
        await deps.pool.query('SELECT 1');
        return { status: 'ok' };
      } catch {
        return reply.status(503).send({ status: 'unavailable' });
      }
    },
  );

  app.get(
    '/api/meta',
    { schema: { tags: ['meta'], response: { 200: zInstanceMeta } } },
    async () => ({
      oauth: {
        google: config.GOOGLE_CLIENT_ID !== undefined,
        github: config.GITHUB_CLIENT_ID !== undefined,
        oidc: config.oidc?.label ?? null,
      },
      passwordReset: config.SMTP_URL !== undefined,
      passwordSignupEnabled: !config.DISABLE_PASSWORD_SIGNUP,
      trashRetentionDays: config.TRASH_RETENTION_DAYS,
      // Read per request, not at boot: the admin panel flips this at runtime
      // and the login page is what has to stop offering the form.
      signupEnabled: (await getInstanceSettings(deps.db)).signupEnabled,
      media: {
        ocr: mediaText.engines.ocr !== null,
        transcription: mediaText.engines.transcriber !== null,
      },
      errorReporting: errorReporter.enabled,
    }),
  );

  // Attached before any route can publish: the dispatcher is the second
  // reader of every realtime event.
  const webhooks = new WebhookDispatcher(deps.db, deps.enqueueWebhook ?? (async () => {}), app.log);
  await webhooks.refresh();
  // The embedding indexer is the third reader: a published content change is
  // a note whose words may have moved. Only with an embedding model at all.
  const enqueueAiIndex = deps.enqueueAiIndex ?? (async () => {});
  const indexer = ai?.hasEmbeddings
    ? (event: Parameters<NonNullable<Realtime['onPublish']>>[1]) => {
        const noteId = noteIdToReindex(event);
        if (noteId) {
          enqueueAiIndex({ kind: 'note', noteId }).catch((err) =>
            app.log.warn({ err, noteId }, 'could not enqueue an embedding'),
          );
        }
      }
    : undefined;
  realtime.onPublish = indexer
    ? (userIds, event) => {
        webhooks.publish(userIds, event);
        indexer(event);
      }
    : webhooks.publish;

  registerSettingsRoutes(app, deps.db, realtime, config, {
    onAiChange: async (userId, enabled) => {
      // Opting out takes the derived vectors with it; opting in indexes what is there.
      if (!enabled) await dropOwnerEmbeddings(deps.db, userId);
      else if (ai?.hasEmbeddings) await enqueueAiIndex({ kind: 'sweep' });
    },
  });
  registerApiTokenRoutes(app, deps.db);
  registerOAuthRoutes(app, deps.db);
  registerWebhookRoutes(app, deps.db, config, webhooks);
  registerAdminRoutes(app, deps.db, config, deps.storage);
  registerProtectionRoutes(app, deps.db);
  const enqueueGoogleTasksSync = deps.enqueueGoogleTasksSync ?? (async () => {});
  const googleTasks = googleTasksMirror(deps.db, config, enqueueGoogleTasksSync, app.log);
  registerNotesRoutes(app, deps.db, realtime, config, deps.storage, googleTasks);
  registerItemRoutes(app, deps.db, realtime);
  registerLabelRoutes(app, deps.db, realtime);
  registerSearchRoutes(app, deps.db, ai);
  registerAiRoutes(app, deps.db, ai);
  await registerAttachmentRoutes(app, deps.db, deps.storage, realtime, config, mediaText);
  registerMediaTextRoutes(app, deps.db, deps.storage, realtime, mediaText);
  registerLinkPreviewRoutes(app, deps.db, deps.enqueueLinkPreview ?? (async () => {}));
  registerReminderRoutes(app, deps.db, config, realtime, googleTasks);
  registerCalendarRoutes(app, deps.db, config);
  registerSharingRoutes(
    app,
    deps.db,
    realtime,
    config,
    deps.storage,
    googleTasks,
    deps.enqueueShareEmail,
  );
  registerImportExportRoutes(app, deps.db, deps.storage, deps.enqueueJob ?? (async () => {}));
  registerInboundEmailRoutes(app, deps.db, config, deps.storage, realtime);
  registerGoogleRoutes(app, deps.db, config, deps.storage, enqueueGoogleTasksSync);
  registerErrorReportRoutes(app, deps.db);
  registerMcp(app, config, deps.db);

  // Production: serve the built SPA same-origin with the strict CSP.
  if (spaDist) await registerSpa(app, spaDist);
  else if (config.isProd) app.log.warn('web dist not found — API-only mode');

  return app;
}
