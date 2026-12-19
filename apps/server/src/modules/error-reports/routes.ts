import { zClientErrorReport } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Db } from '../../db/client.js';
import { userSettings } from '../../db/schema/settings.js';
import { errors } from '../../lib/errors.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** Sends scrubbed error reports to the operator's endpoint; a no-op without a DSN. */
    errorReporter: import('../../lib/error-reporting.js').ErrorReporter;
  }
}

/**
 * The browser's way of reporting an error. It goes through the instance rather
 * than straight to the endpoint for three reasons: the app's CSP and the
 * "same origin, no CORS" rule stay as they are, the endpoint's address never
 * has to be handed to every visitor, and the report passes a second scrubbing
 * on the server before it leaves the instance.
 *
 * A 404 when the operator configured no endpoint — the same "absent, not
 * refused" the `/metrics` route has — and a quiet 204 for an account that
 * opted out of reports or has OpenKeep extras off.
 */
export function registerErrorReportRoutes(app: App, db: Db): void {
  app.post(
    '/api/client-errors',
    {
      // Small by design: a stack trace and a message, nothing the page holds.
      bodyLimit: 32 * 1024,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags: ['meta'],
        description:
          'Browser error report, forwarded (scrubbed) to the instance’s error-reporting endpoint. 404 when the operator has not configured one; 204 when accepted or when the signed-in account opted out.',
        body: zClientErrorReport,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      if (!app.errorReporter.enabled) throw errors.notFound();

      // Optional sign-in: a crash on the login page has no session, but a
      // signed-in person's opt-out has to hold on the server too.
      try {
        await app.requireAuth(req, reply);
        const [row] = await db
          .select({ on: userSettings.errorReports, extras: userSettings.openkeepExtras })
          .from(userSettings)
          .where(eq(userSettings.userId, req.user.id))
          .limit(1);
        // Reporting is an extra: without extras (the default) the account sends none.
        if (!row?.extras || !row.on) return reply.status(204).send(null);
      } catch {
        // anonymous — fine
      }

      app.errorReporter.captureClientReport(req.body);
      return reply.status(204).send(null);
    },
  );
}
