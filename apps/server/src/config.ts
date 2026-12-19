import fs from 'node:fs';
import path from 'node:path';
import { LIMITS } from '@openkeep/shared';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  APP_URL: z.url(),
  STORAGE_DIR: z.string().default('./storage'),
  /**
   * Where attachment bytes live. `disk` (default) keeps them under STORAGE_DIR; `s3`
   * keeps them in an S3-compatible bucket (AWS S3, MinIO, Garage, R2, …). The export
   * and import scratch zips stay on STORAGE_DIR either way.
   */
  STORAGE_DRIVER: z.enum(['disk', 's3']).default('disk'),
  /** Endpoint of an S3-compatible server; unset means AWS S3 itself. */
  S3_ENDPOINT: z
    .url()
    .refine((v) => /^https?:\/\//.test(v), 'S3_ENDPOINT must start with http:// or https://')
    .optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'S3_BUCKET must be a valid bucket name')
    .optional(),
  /** Static credentials; when both are unset the AWS default chain (role, profile, env) applies. */
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  /** `bucket` in the path instead of the host. Defaults to on when S3_ENDPOINT is set. */
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  /** Folder inside the bucket, so one bucket can serve several instances. */
  S3_KEY_PREFIX: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  METRICS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /** Bearer token for `GET /metrics`; unset leaves the endpoint unauthenticated. */
  METRICS_TOKEN: z.string().min(16, 'METRICS_TOKEN must be at least 16 characters').optional(),
  /** Days a trashed note survives. Keep's 7 by default; capped so the banner stays truthful. */
  TRASH_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(LIMITS.trashRetentionDays),
  /**
   * Five-field cron for the scheduled backup; unset means no backup job at all.
   * Only the shape is checked here — pg-boss owns the semantics — but an
   * obviously wrong value must fail at boot rather than silently never fire.
   */
  BACKUP_CRON: z
    .string()
    .regex(/^\S+(\s+\S+){4}$/, 'BACKUP_CRON must be a 5-field cron expression')
    .optional(),
  BACKUP_DIR: z.string().default('./backups'),
  /** `dir` writes the archives to BACKUP_DIR; `bucket` writes them to the S3 bucket instead. */
  BACKUP_TARGET: z.enum(['dir', 'bucket']).default('dir'),
  /** Archives kept per account before the oldest is deleted. */
  BACKUP_KEEP: z.coerce.number().int().min(1).max(365).default(7),
  /**
   * Comma-separated e-mails that administer this instance. Unset means nobody
   * does — the admin panel simply is not there. Deliberately env and not a
   * column: who owns the deploy is a property of the deploy, it needs no
   * bootstrap answer for an empty database, and no request can grant it.
   */
  ADMIN_EMAILS: z.string().optional(),
  /**
   * Megabytes of attachments one account may own. Unset means no ceiling —
   * a single-user instance should not have to think about this at all.
   */
  USER_STORAGE_QUOTA_MB: z.coerce.number().int().min(1).max(10_000_000).optional(),
  /**
   * Let outgoing webhooks reach private/loopback/link-local addresses. Off by
   * default: on a multi-user instance any account could otherwise aim an
   * endpoint at the cloud metadata service or a neighbouring container. A
   * homelab turns it on, because `http://homeassistant.local:8123` is the
   * whole point — and only the deploy owner can make that call.
   */
  WEBHOOK_ALLOW_PRIVATE_TARGETS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
});

/** The S3 connection, resolved and validated; null when no S3_BUCKET is configured. */
export interface S3Config {
  endpoint: string | undefined;
  region: string;
  bucket: string;
  credentials: { accessKeyId: string; secretAccessKey: string } | undefined;
  forcePathStyle: boolean;
  /** Empty, or `folder/` with its trailing slash. */
  keyPrefix: string;
}

/** `/a//b/` → `a/b/`; rejects dot segments so a prefix can never climb out of its folder. */
export function normalizeKeyPrefix(raw: string | undefined): string {
  const segments = (raw ?? '').split('/').filter((seg) => seg !== '');
  if (segments.some((seg) => seg === '.' || seg === '..')) {
    throw new Error('S3_KEY_PREFIX must not contain "." or ".." segments');
  }
  return segments.length === 0 ? '' : `${segments.join('/')}/`;
}

export type Config = z.infer<typeof EnvSchema> & {
  /** The bucket connection, whenever S3_BUCKET is set (needed by `storage:migrate` too). */
  s3: S3Config | null;
  isProd: boolean;
  isDev: boolean;
  isTest: boolean;
  storageDirAbs: string;
  backupDirAbs: string;
  /** ADMIN_EMAILS, split and lowercased once at boot. */
  adminEmails: string[];
  /** USER_STORAGE_QUOTA_MB in bytes, or null when this instance has no cap. */
  storageQuotaBytes: number | null;
};

/** Load `.env` from cwd or repo root without overriding real env vars. */
export function loadDotenv(): void {
  for (const rel of ['.env', '../../.env']) {
    const abs = path.resolve(process.cwd(), rel);
    if (fs.existsSync(abs)) {
      process.loadEnvFile(abs);
      return;
    }
  }
}

/** Parse and validate configuration; throws a readable error listing every problem. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // `FOO=` in a .env file must behave like an unset variable.
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const lines = parsed.error.issues.map(
      (i) => `  - ${i.path.join('.') || '(env)'}: ${i.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const cfg = parsed.data;
  if ((cfg.GOOGLE_CLIENT_ID === undefined) !== (cfg.GOOGLE_CLIENT_SECRET === undefined)) {
    throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together');
  }
  if ((cfg.GITHUB_CLIENT_ID === undefined) !== (cfg.GITHUB_CLIENT_SECRET === undefined)) {
    throw new Error('GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET must be set together');
  }
  if ((cfg.VAPID_PUBLIC_KEY === undefined) !== (cfg.VAPID_PRIVATE_KEY === undefined)) {
    throw new Error('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together');
  }
  if ((cfg.S3_ACCESS_KEY_ID === undefined) !== (cfg.S3_SECRET_ACCESS_KEY === undefined)) {
    throw new Error('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together');
  }
  if (cfg.STORAGE_DRIVER === 's3' && cfg.S3_BUCKET === undefined) {
    throw new Error('STORAGE_DRIVER=s3 needs S3_BUCKET');
  }
  if (cfg.BACKUP_TARGET === 'bucket' && cfg.STORAGE_DRIVER !== 's3') {
    throw new Error('BACKUP_TARGET=bucket needs STORAGE_DRIVER=s3');
  }
  const s3: S3Config | null =
    cfg.S3_BUCKET === undefined
      ? null
      : {
          endpoint: cfg.S3_ENDPOINT,
          region: cfg.S3_REGION,
          bucket: cfg.S3_BUCKET,
          credentials:
            cfg.S3_ACCESS_KEY_ID !== undefined && cfg.S3_SECRET_ACCESS_KEY !== undefined
              ? { accessKeyId: cfg.S3_ACCESS_KEY_ID, secretAccessKey: cfg.S3_SECRET_ACCESS_KEY }
              : undefined,
          forcePathStyle: cfg.S3_FORCE_PATH_STYLE ?? cfg.S3_ENDPOINT !== undefined,
          keyPrefix: normalizeKeyPrefix(cfg.S3_KEY_PREFIX),
        };
  return {
    ...cfg,
    s3,
    isProd: cfg.NODE_ENV === 'production',
    isDev: cfg.NODE_ENV === 'development',
    isTest: cfg.NODE_ENV === 'test',
    storageDirAbs: path.resolve(process.cwd(), cfg.STORAGE_DIR),
    backupDirAbs: path.resolve(process.cwd(), cfg.BACKUP_DIR),
    adminEmails: (cfg.ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0),
    storageQuotaBytes:
      cfg.USER_STORAGE_QUOTA_MB === undefined ? null : cfg.USER_STORAGE_QUOTA_MB * 1024 * 1024,
  };
}
