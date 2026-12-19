import type { PgBoss } from 'pg-boss';
import { buildApp } from './app.js';
import { createAuth } from './auth/auth.js';
import { loadConfig, loadDotenv } from './config.js';
import { createDb } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import {
  AI_INDEX_NOTE_QUEUE,
  AI_INDEX_SWEEP_QUEUE,
  SHARE_EMAIL_QUEUE,
  startJobs,
} from './jobs/index.js';
import { installCrashReporting } from './lib/error-reporting.js';
import { createMailer } from './lib/mailer.js';
import { createStorage } from './lib/storage.js';
import { unverifiedAdminAccounts } from './modules/admin/service.js';
import type { EnqueueAiIndex } from './modules/ai/indexing.js';
import { googleConfigured } from './modules/google/connection.js';
import type { EnqueueGoogleTasksSync } from './modules/google/tasks.js';
import type { SmtpReceiver } from './modules/inbound-email/smtp.js';
import { startSmtpReceiver } from './modules/inbound-email/smtp.js';
import { createMediaEngines, NO_ENGINES } from './modules/media-text/engines.js';
import type { MediaText } from './modules/media-text/service.js';
import type { EnqueueShareEmail, ShareEmailJob } from './modules/sharing/email.js';
import type { EnqueueWebhook } from './modules/webhooks/dispatcher.js';
import { Realtime } from './realtime/registry.js';

loadDotenv();

const config = loadConfig();

await runMigrations(config.DATABASE_URL);

const { pool, db } = createDb(config.DATABASE_URL);
const auth = createAuth(config, db);
const storage = createStorage(config);
await storage.init();

let enqueueLinkPreview: (url: string, requestedBy: string) => Promise<void> = async () => {};
let enqueueJob: (queue: 'import-takeout' | 'export-user-data', jobId: string) => Promise<void> =
  async () => {};
let enqueueWebhook: EnqueueWebhook = async () => {};
let enqueueMediaText: (attachmentId: string) => Promise<void> = async () => {};
// The routes read `engines` per request; they are probed (with the app's
// logger) before the server starts listening.
const mediaText: MediaText = {
  engines: NO_ENGINES,
  enqueue: (id) => enqueueMediaText(id),
};
let enqueueGoogleTasksSync: EnqueueGoogleTasksSync = async () => {};
let enqueueAiIndex: EnqueueAiIndex = async () => {};
// Mail goes out only when the operator configured SMTP; otherwise the routes
// get no enqueue function and nothing is ever queued.
const mailer = createMailer(config);
let enqueueShareEmail: EnqueueShareEmail = async () => {};
const realtime = new Realtime();
const app = await buildApp(config, {
  db,
  pool,
  auth,
  storage,
  realtime,
  enqueueLinkPreview: (url, requestedBy) => enqueueLinkPreview(url, requestedBy),
  enqueueJob: (queue, jobId) => enqueueJob(queue, jobId),
  enqueueWebhook: (job) => enqueueWebhook(job),
  mediaText,
  enqueueGoogleTasksSync: (job) => enqueueGoogleTasksSync(job),
  enqueueAiIndex: (job) => enqueueAiIndex(job),
  ...(mailer ? { enqueueShareEmail: (job: ShareEmailJob) => enqueueShareEmail(job) } : {}),
});

let boss: PgBoss | undefined;
let smtpReceiver: SmtpReceiver | undefined;
let shuttingDown = false;
const shutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'shutting down');
  await smtpReceiver?.close();
  await boss?.stop({ graceful: false });
  await app.close();
  await pool.end();
  process.exit(0);
};
installCrashReporting(app.errorReporter, app.log);
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  mediaText.engines = await createMediaEngines(config, app.log);
  const mediaEngines = mediaText.engines;
  await app.listen({ port: config.PORT, host: config.HOST });
  boss = await startJobs(
    config,
    pool,
    db,
    app.log,
    storage,
    realtime,
    app.metrics,
    mediaEngines,
    app.ai,
    app.errorReporter,
    mailer ?? undefined,
  );
  enqueueLinkPreview = async (url, requestedBy) => {
    const { urlHashOf, normalizeUrl } = await import('./modules/link-preview/service.js');
    await boss?.send(
      'link-preview-fetch',
      { url, requestedBy },
      { singletonKey: urlHashOf(normalizeUrl(url)) },
    );
  };
  enqueueJob = async (queue, jobId) => {
    await boss?.send(queue, { jobId }, { singletonKey: jobId });
  };
  enqueueWebhook = async (job) => {
    await boss?.send('webhook-deliver', job);
  };
  if (mailer) {
    enqueueShareEmail = async (job) => {
      // One message per person per note, however often the request is retried.
      await boss?.send(SHARE_EMAIL_QUEUE, job, {
        singletonKey: `${job.noteId}:${job.recipientId}`,
      });
    };
  }
  if (mediaEngines.ocr || mediaEngines.transcriber) {
    enqueueMediaText = async (attachmentId) => {
      await boss?.send('media-text', { attachmentId }, { singletonKey: attachmentId });
    };
  }
  if (googleConfigured(config)) {
    enqueueGoogleTasksSync = async (job) => {
      await boss?.send('google-tasks-sync', job, { singletonKey: `${job.userId}:${job.noteId}` });
    };
  }
  if (config.inbound?.smtp) {
    smtpReceiver = await startSmtpReceiver(
      { db, storage, realtime, config, log: app.log },
      config.inbound.smtp,
    );
  }
  if (app.ai?.hasEmbeddings) {
    const delay = app.ai.config.indexDelaySeconds;
    enqueueAiIndex = async (job) => {
      if (job.kind === 'sweep') await boss?.send(AI_INDEX_SWEEP_QUEUE, {});
      else {
        await boss?.send(
          AI_INDEX_NOTE_QUEUE,
          { noteId: job.noteId },
          { singletonKey: job.noteId, startAfter: delay },
        );
      }
    };
  }
  if (app.ai) {
    const { chat, embeddings, hosts } = app.ai.status();
    app.log.info({ chat, embeddings, hosts }, 'AI provider configured');
  }
  // An ADMIN_EMAILS account counts only once its address is proven; say so
  // where the operator looks, instead of leaving a panel that never appears.
  for (const email of await unverifiedAdminAccounts(db, config)) {
    app.log.warn(
      { email },
      'ADMIN_EMAILS account has an unverified address and no admin panel; run admin:verify-email (see DEPLOYMENT.md)',
    );
  }
  app.log.info(`OpenKeep API ready on :${config.PORT} (${config.NODE_ENV})`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
