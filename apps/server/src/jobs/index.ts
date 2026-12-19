import { eq } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { PgBoss } from 'pg-boss';
import type { Config } from '../config.js';
import type { Db } from '../db/client.js';
import { userJobs } from '../db/schema/jobs.js';
import type { ErrorReporter } from '../lib/error-reporting.js';
import type { Mailer } from '../lib/mailer.js';
import type { Metrics } from '../lib/metrics.js';
import { trackJob } from '../lib/metrics.js';
import type { Storage } from '../lib/storage.js';
import { indexNote, sweepIndex } from '../modules/ai/indexing.js';
import type { AiService } from '../modules/ai/service.js';
import type { QuotaOpts } from '../modules/attachments/service.js';
import { runScheduledBackup } from '../modules/backup/service.js';
import { googleConfigured } from '../modules/google/connection.js';
import { syncReminderTask } from '../modules/google/tasks.js';
import {
  cleanupExpiredExports,
  cleanupStaleImports,
  reconcileStorage,
  runExport,
  runTakeoutImport,
} from '../modules/import-export/service.js';
import { pruneInboundMessages } from '../modules/inbound-email/service.js';
import { fetchLinkPreview } from '../modules/link-preview/fetcher.js';
import {
  normalizeUrl,
  pruneExpiredPreviews,
  storeFetched,
} from '../modules/link-preview/service.js';
import type { MediaEngines } from '../modules/media-text/engines.js';
import { claimBacklog, mediaTextJob } from '../modules/media-text/service.js';
import { purgeExpiredTrash } from '../modules/notes/service.js';
import { configureWebPush, pushFiredReminders } from '../modules/reminders/push.js';
import type { FiredReminder } from '../modules/reminders/service.js';
import { fireDueReminders, fireReminderFollowUps } from '../modules/reminders/service.js';
import type { ShareEmailJob } from '../modules/sharing/email.js';
import { sendShareEmailJob } from '../modules/sharing/email.js';
import type { DeliveryOptions } from '../modules/webhooks/delivery.js';
import { deliverWebhook } from '../modules/webhooks/delivery.js';
import type { WebhookJob } from '../modules/webhooks/dispatcher.js';
import { buildPayload, findWebhookById, recordAttempt } from '../modules/webhooks/service.js';
import type { Realtime } from '../realtime/registry.js';

interface QueryablePool {
  query: (text: string, values?: unknown[]) => Promise<unknown>;
}

type Publisher = Pick<Realtime, 'publishToUsers'>;

async function jobRow(db: Db, jobId: string) {
  const [row] = await db
    .select({ userId: userJobs.userId, status: userJobs.status })
    .from(userJobs)
    .where(eq(userJobs.id, jobId))
    .limit(1);
  return row;
}

function publishOutcome(
  realtime: Publisher | undefined,
  userId: string,
  jobId: string,
  kind: 'import' | 'export',
  status: string,
): void {
  if (!realtime) return;
  if (status === 'done') {
    realtime.publishToUsers([userId], { type: 'job.completed', payload: { jobId, kind } });
  } else if (status === 'failed') {
    realtime.publishToUsers([userId], { type: 'job.failed', payload: { jobId, kind } });
  }
}

/** `import-takeout` worker body: run the import, stream job.* events to the owner. */
export async function importTakeoutJob(
  db: Db,
  storage: Storage,
  jobId: string,
  quota: QuotaOpts,
  realtime?: Publisher,
): Promise<void> {
  const job = await jobRow(db, jobId);
  if (!job) return;
  await runTakeoutImport(db, storage, jobId, quota, (done, total) => {
    // The service already throttles this callback (every 5 notes + final).
    realtime?.publishToUsers([job.userId], {
      type: 'job.progress',
      payload: { jobId, progress: done, total },
    });
  });
  const after = await jobRow(db, jobId);
  if (after) publishOutcome(realtime, after.userId, jobId, 'import', after.status);
}

/** `export-user-data` worker body. */
export async function exportUserDataJob(
  db: Db,
  storage: Storage,
  jobId: string,
  realtime?: Publisher,
): Promise<void> {
  await runExport(db, storage, jobId);
  const after = await jobRow(db, jobId);
  if (after) publishOutcome(realtime, after.userId, jobId, 'export', after.status);
}

/** `link-preview-fetch` worker body: fetch, store, then nudge the requester. */
export async function linkPreviewFetchJob(
  db: Db,
  data: { url: string; requestedBy?: string },
  realtime?: Publisher,
): Promise<void> {
  const normalized = normalizeUrl(data.url);
  const result = await fetchLinkPreview(normalized).catch(() => ({ ok: false as const }));
  await storeFetched(db, normalized, result);
  if (data.requestedBy) {
    // The requester's chips poll while pending — this makes resolution instant.
    realtime?.publishToUsers([data.requestedBy], {
      type: 'link_preview.resolved',
      payload: { url: data.url },
    });
  }
}

/**
 * `webhook-deliver` worker body: one POST, then record what came back.
 *
 * A failure is rethrown so pg-boss retries it with backoff, and the endpoint
 * is re-read on every attempt — an endpoint deleted or switched off between
 * the event and the delivery simply stops delivering, which is what "off"
 * should mean to somebody who just clicked it.
 */
export async function webhookDeliverJob(
  db: Db,
  data: WebhookJob,
  opts: DeliveryOptions,
): Promise<void> {
  const webhook = await findWebhookById(db, data.webhookId);
  if (!webhook?.enabled) return;
  const payload = await buildPayload(db, data.userId, data);
  const outcome = await deliverWebhook({ url: webhook.url, secret: webhook.secret }, payload, opts);
  await recordAttempt(db, webhook.id, outcome);
  if (!outcome.ok) throw new Error(outcome.error ?? 'webhook delivery failed');
}

/**
 * `fire-reminders` worker body, run every minute: the occurrences now due and
 * the second notices a day after them (REM-04), each told to the person's open
 * apps and — only where they subscribed a browser — by push.
 */
export async function fireRemindersJob(
  db: Db,
  now: Date,
  realtime?: Publisher,
  push?: (fired: FiredReminder[]) => Promise<void>,
): Promise<FiredReminder[]> {
  const fired = [...(await fireDueReminders(db, now)), ...(await fireReminderFollowUps(db, now))];
  for (const f of fired) {
    realtime?.publishToUsers([f.userId], {
      type: 'reminder.fired',
      payload: { noteId: f.noteId, title: f.noteTitle, remindAt: f.remindAt.toISOString() },
    });
  }
  if (fired.length > 0 && push) await push(fired);
  return fired;
}

export const AI_INDEX_NOTE_QUEUE = 'ai-index-note';
export const SHARE_EMAIL_QUEUE = 'share-email';
export const AI_INDEX_SWEEP_QUEUE = 'ai-index-sweep';

/**
 * Every worker body runs through here, so a queue is never counted twice and a
 * crash is never missed. A failed webhook delivery is the one exception: it
 * throws on purpose, to be retried, whenever somebody's receiver is down — that
 * is their endpoint's health, not a defect of this app.
 */
export function jobRunner(metrics: Metrics | undefined, reporter: ErrorReporter | undefined) {
  return <T>(queue: string, body: () => Promise<T>): Promise<T> =>
    trackJob(metrics, queue, body).catch((err: unknown) => {
      if (queue !== 'webhook-deliver') reporter?.captureException(err, { source: 'job', queue });
      throw err;
    });
}

/**
 * pg-boss over the shared pg Pool. In-process workers; idempotent schedules.
 */
export async function startJobs(
  config: Config,
  pool: QueryablePool,
  db: Db,
  log: FastifyBaseLogger,
  storage?: Storage,
  realtime?: Realtime,
  metrics?: Metrics,
  engines?: MediaEngines,
  ai?: AiService,
  reporter?: ErrorReporter,
  mailer?: Mailer,
): Promise<PgBoss> {
  const boss = new PgBoss({
    db: {
      executeSql: (text, values) =>
        pool.query(text, values) as Promise<{ rows: unknown[]; rowCount: number }>,
    },
  });
  boss.on('error', (err) => log.error({ err }, 'pg-boss error'));

  await boss.start();
  await registerJobs(
    boss,
    config,
    db,
    log,
    storage,
    realtime,
    metrics,
    engines,
    ai,
    reporter,
    mailer,
  );
  return boss;
}

/** The part of pg-boss the registration uses — what a test fakes to read the wiring. */
export type JobBoss = Pick<PgBoss, 'createQueue' | 'schedule' | 'work' | 'send'>;

/**
 * Every queue, schedule and worker, separate from starting pg-boss so the
 * wiring (which queues exist under which config, their retry options, what a
 * worker passes on) can be asserted without a database.
 */
export async function registerJobs(
  boss: JobBoss,
  config: Config,
  db: Db,
  log: FastifyBaseLogger,
  storage?: Storage,
  realtime?: Realtime,
  metrics?: Metrics,
  engines?: MediaEngines,
  ai?: AiService,
  reporter?: ErrorReporter,
  mailer?: Mailer,
): Promise<void> {
  const work = jobRunner(metrics, reporter);

  await boss.createQueue('purge-trash');
  await boss.schedule('purge-trash', '0 * * * *');
  await boss.work('purge-trash', async () =>
    work('purge-trash', async () => {
      const purged = await purgeExpiredTrash(db, new Date(), storage, config.TRASH_RETENTION_DAYS);
      if (purged > 0) log.info({ purged }, 'purged expired trash');
    }),
  );

  const pushEnabled = configureWebPush(config);
  await boss.createQueue('fire-reminders');
  await boss.schedule('fire-reminders', '* * * * *');
  await boss.work('fire-reminders', async () =>
    work('fire-reminders', async () => {
      const fired = await fireRemindersJob(
        db,
        new Date(),
        realtime,
        pushEnabled ? (list) => pushFiredReminders(db, list) : undefined,
      );
      if (fired.length > 0) log.info({ count: fired.length }, 'reminders fired');
    }),
  );

  // Retries are the feature here: a receiver that is down for a minute must
  // not cost the event. Five tries over an exponential backoff capped at an
  // hour, and a delivery that cannot finish in a minute is a dead endpoint.
  await boss.createQueue('webhook-deliver', {
    retryLimit: 5,
    retryDelay: 10,
    retryBackoff: true,
    retryDelayMax: 3600,
    expireInSeconds: 60,
  });
  await boss.work<WebhookJob>('webhook-deliver', async ([job]) => {
    if (!job) return;
    await work('webhook-deliver', () =>
      webhookDeliverJob(db, job.data, {
        allowPrivateTargets: config.WEBHOOK_ALLOW_PRIVATE_TARGETS,
      }).catch((err: unknown) => {
        // Rethrown for pg-boss's retry; logged so a failing endpoint is visible.
        log.warn({ err, webhookId: job.data.webhookId }, 'webhook delivery failed; will retry');
        throw err;
      }),
    );
  });

  // "Note shared with you" mail. Only with SMTP configured; a relay that is
  // down is retried with backoff for about a day, and a send that cannot
  // finish within the SMTP timeouts plus a margin is a stuck one.
  if (mailer) {
    await boss.createQueue(SHARE_EMAIL_QUEUE, {
      retryLimit: 8,
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 3 * 3600,
      expireInSeconds: config.SMTP_CONNECT_TIMEOUT_SECONDS + config.SMTP_TIMEOUT_SECONDS * 4 + 30,
    });
    await boss.work<ShareEmailJob>(SHARE_EMAIL_QUEUE, async ([job]) => {
      if (!job) return;
      await work(SHARE_EMAIL_QUEUE, () => sendShareEmailJob(db, mailer, config, job.data));
    });
  }

  // Google Tasks mirror of reminders. `stately` with a per-(user, note)
  // singleton key: at most one waiting and one running job per reminder, so a
  // burst of edits collapses into one reconciliation and two never race to
  // create the same task. Retries cover Google being briefly down.
  if (googleConfigured(config)) {
    await boss.createQueue('google-tasks-sync', {
      policy: 'stately',
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 3600,
      expireInSeconds: 120,
    });
    await boss.work<{ userId: string; noteId: string }>('google-tasks-sync', async ([job]) => {
      if (!job) return;
      await work('google-tasks-sync', () =>
        syncReminderTask({ db, config }, job.data.userId, job.data.noteId),
      );
    });
  }

  if (ai?.hasEmbeddings) {
    // `stately` + the note id as singletonKey: one queued and one running job
    // per note. The edits of a burst land on the job already waiting out its
    // delay, so a minute of typing costs one embedding, not one per keystroke.
    await boss.createQueue(AI_INDEX_NOTE_QUEUE, {
      policy: 'stately',
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
      expireInSeconds: Math.ceil(ai.config.timeoutMs / 1000) + 30,
    });
    await boss.work<{ noteId: string }>(AI_INDEX_NOTE_QUEUE, async ([job]) => {
      if (!job) return;
      await work(AI_INDEX_NOTE_QUEUE, () => indexNote(db, ai, job.data.noteId));
    });

    // The catch-all: notes no event announced (imports, a model change, a
    // missed job) and an account that just opted in. Batches of 200 a run.
    await boss.createQueue(AI_INDEX_SWEEP_QUEUE, { policy: 'stately', expireInSeconds: 3600 });
    await boss.schedule(AI_INDEX_SWEEP_QUEUE, '*/10 * * * *');
    await boss.work(AI_INDEX_SWEEP_QUEUE, async () =>
      work(AI_INDEX_SWEEP_QUEUE, async () => {
        const counts = await sweepIndex(db, ai, { limit: 200 });
        if (counts.indexed + counts.removed > 0) log.info(counts, 'embedding sweep');
      }),
    );
  }

  await boss.createQueue('link-preview-fetch');
  await boss.work<{ url: string; requestedBy?: string }>('link-preview-fetch', async ([job]) => {
    if (!job) return;
    await work('link-preview-fetch', () => linkPreviewFetchJob(db, job.data, realtime));
  });

  if (storage && engines && (engines.ocr || engines.transcriber)) {
    // Reading media is slow (seconds for a picture, minutes for a long
    // recording on a CPU), so the queue's lease covers the longest read a
    // configured engine may take. No pg-boss retries: a failure is recorded
    // on the attachment, where the person sees it and can retry.
    const longest = Math.max(
      engines.ocr ? config.OCR_TIMEOUT_SECONDS : 0,
      engines.transcriber ? config.TRANSCRIBE_TIMEOUT_SECONDS : 0,
    );
    await boss.createQueue('media-text', { retryLimit: 0, expireInSeconds: longest + 60 });
    await boss.work<{ attachmentId: string }>(
      'media-text',
      { pollingIntervalSeconds: 1 },
      async ([job]) => {
        if (!job) return;
        await work('media-text', () =>
          mediaTextJob(db, storage, engines, job.data.attachmentId, realtime, log),
        );
      },
    );

    // Everything the upload routes did not queue themselves: imports, email,
    // media from before an engine was configured, reads a restart cut short.
    await boss.createQueue('media-text-backlog');
    await boss.schedule('media-text-backlog', '* * * * *');
    await boss.work('media-text-backlog', async () =>
      work('media-text-backlog', async () => {
        const ids = await claimBacklog(db, engines, 30);
        for (const attachmentId of ids) {
          await boss.send('media-text', { attachmentId }, { singletonKey: attachmentId });
        }
        if (ids.length > 0) log.info({ count: ids.length }, 'queued media for text reading');
      }),
    );
  }

  if (storage) {
    await boss.createQueue('import-takeout');
    await boss.work<{ jobId: string }>('import-takeout', async ([job]) => {
      if (!job) return;
      await work('import-takeout', () =>
        importTakeoutJob(
          db,
          storage,
          job.data.jobId,
          { quotaBytes: config.storageQuotaBytes },
          realtime,
        ),
      );
    });

    await boss.createQueue('export-user-data');
    await boss.work<{ jobId: string }>('export-user-data', async ([job]) => {
      if (!job) return;
      await work('export-user-data', () =>
        exportUserDataJob(db, storage, job.data.jobId, realtime),
      );
    });

    if (config.BACKUP_CRON) {
      await boss.createQueue('scheduled-backup');
      await boss.schedule('scheduled-backup', config.BACKUP_CRON);
      await boss.work('scheduled-backup', async () =>
        work('scheduled-backup', async () => {
          const result = await runScheduledBackup(db, storage, {
            dir: config.backupDirAbs,
            keep: config.BACKUP_KEEP,
            target: config.BACKUP_TARGET,
          });
          const level = result.failed > 0 ? 'warn' : 'info';
          log[level](
            {
              ...result,
              target: config.BACKUP_TARGET,
              ...(config.BACKUP_TARGET === 'dir' ? { dir: config.backupDirAbs } : {}),
            },
            'scheduled backup',
          );
        }),
      );
    }

    await boss.createQueue('cleanup-storage');
    await boss.schedule('cleanup-storage', '30 3 * * *');
    await boss.work('cleanup-storage', async () =>
      work('cleanup-storage', async () => {
        const exportsRemoved = await cleanupExpiredExports(db, storage);
        const staleImports = await cleanupStaleImports(db, storage);
        const previewsRemoved = await pruneExpiredPreviews(db);
        const orphansRemoved = await reconcileStorage(db, storage);
        const emailsForgotten = await pruneInboundMessages(db, new Date());
        if (
          exportsRemoved + staleImports + previewsRemoved + orphansRemoved + emailsForgotten >
          0
        ) {
          log.info(
            { exportsRemoved, staleImports, previewsRemoved, orphansRemoved, emailsForgotten },
            'storage cleanup',
          );
        }
      }),
    );
  }
}
