import fs from 'node:fs';
import path from 'node:path';
import { LIMITS } from '@openkeep/shared';
import { z } from 'zod';
import { type ParsedDsn, parseDsn } from './lib/error-reporting.js';

/** `true` and nothing else turns a flag on, like the other boolean switches here. */
const flag = z
  .string()
  .optional()
  .transform((v) => v === 'true');

const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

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
  /**
   * Test seam, never for a real deploy: send every server-side call to Google
   * (token exchange, Drive, Tasks, revocation) to a fake Google at this origin.
   * The e2e suite and the integration tests set it; production refuses to boot
   * with it.
   */
  GOOGLE_TEST_ORIGIN: z
    .url()
    .refine((v) => /^https?:\/\//.test(v), 'GOOGLE_TEST_ORIGIN must start with http:// or https://')
    .transform((v) => v.replace(/\/+$/, ''))
    .optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  /**
   * Generic OpenID Connect sign-in (Authentik, Keycloak, Pocket ID, …): the
   * issuer, from which `/.well-known/openid-configuration` is derived, or the
   * discovery document's URL itself. Unset both and the button is not there.
   */
  OIDC_ISSUER: z.url().optional(),
  OIDC_DISCOVERY_URL: z.url().optional(),
  OIDC_CLIENT_ID: z.string().optional(),
  /** Unset for a public client (PKCE only), which Pocket ID and Keycloak allow. */
  OIDC_CLIENT_SECRET: z.string().optional(),
  OIDC_SCOPES: z.string().default('openid profile email'),
  /** The provider's name on the login page: "Continue with <label>". */
  OIDC_BUTTON_LABEL: z.string().trim().min(1).max(40).default('SSO'),
  /**
   * An OIDC sign-in whose email already has an OpenKeep account: `off` refuses
   * it (the person signs in with their password), `verified-email` links the
   * two when the provider vouches for the address (`email_verified`).
   */
  OIDC_ACCOUNT_LINKING: z.enum(['off', 'verified-email']).default('off'),
  /**
   * Closes the email/password sign-up form, so new accounts come only through
   * an identity provider. Existing passwords keep working.
   */
  DISABLE_PASSWORD_SIGNUP: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  /**
   * Outbound mail: password resets and the "Note shared with you" message to a
   * new collaborator. Unset = the instance sends no mail at all.
   */
  SMTP_URL: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  /** Opening the SMTP connection, including DNS and the server's greeting. */
  SMTP_CONNECT_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(300).default(10),
  /** Waiting for the SMTP server's answer to a command already sent. */
  SMTP_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(600).default(30),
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
  /**
   * Create a note by email (docs/DEPLOYMENT.md). Receiving mail is instance
   * configuration and off by default: nothing listens and no route accepts
   * a message until a domain is named AND at least one adapter is switched on.
   * The domain is what `notes+<token>@<domain>` addresses are issued under.
   */
  INBOUND_EMAIL_DOMAIN: z
    .string()
    .regex(HOSTNAME_RE, 'INBOUND_EMAIL_DOMAIN must be a bare hostname such as notes.example.com')
    .optional(),
  /** Adapter 1: the built-in SMTP listener. */
  INBOUND_SMTP_ENABLED: flag,
  INBOUND_SMTP_HOST: z.string().default('0.0.0.0'),
  /** 2525 rather than 25: binding below 1024 needs privileges the container lacks. */
  INBOUND_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(2525),
  /** Optional STARTTLS certificate; both or neither. Without one TLS is not offered. */
  INBOUND_SMTP_TLS_KEY_FILE: z.string().optional(),
  INBOUND_SMTP_TLS_CERT_FILE: z.string().optional(),
  /**
   * Adapter 2: `POST /api/inbound/email` takes a raw RFC 822 message from a
   * relay or mail provider, authenticated with this shared secret.
   */
  INBOUND_EMAIL_HTTP_SECRET: z
    .string()
    .min(32, 'INBOUND_EMAIL_HTTP_SECRET must be at least 32 characters')
    .optional(),
  /** Largest message either adapter accepts, in megabytes (base64 inflates attachments by a third). */
  INBOUND_EMAIL_MAX_SIZE_MB: z.coerce.number().int().min(1).max(100).default(15),
  /**
   * The authserv-id of a relay in front of this instance that stamps
   * `Authentication-Results`. When set, only mail that relay vouched for with
   * `dmarc=pass` is accepted; unset, the From header is taken at face value.
   */
  INBOUND_EMAIL_TRUSTED_RELAY: z.string().min(1).optional(),
  /**
   * Reading the text in images (Keep's "Grab image text", and search that
   * finds words inside pictures). Instance configuration, off unless named:
   * `tesseract` runs the Tesseract CLI on this machine, so no picture ever
   * leaves it. The Docker image ships Tesseract and turns this on.
   */
  OCR_ENGINE: z.enum(['off', 'tesseract']).default('off'),
  /**
   * Tesseract language packs, `+`-joined. The first is the primary model:
   * Portuguese first keeps `ã`/`ç` that the English model flattens. Adding
   * `spa` reads ñ but costs Portuguese accents on the image's packs ("maçã"
   * came back "macá"), so it is opt-in (DECISIONS #51). Packs that are not
   * installed are dropped with a warning at boot.
   */
  OCR_LANGUAGES: z
    .string()
    .regex(/^[A-Za-z0-9_]+(\+[A-Za-z0-9_]+)*$/, 'OCR_LANGUAGES must look like eng+por+spa')
    .default('por+eng'),
  /** The `tesseract` executable; a bare name is looked up on PATH. */
  OCR_TESSERACT_PATH: z.string().min(1).default('tesseract'),
  /** Where the `.traineddata` packs live, when not in Tesseract's own default folder. */
  OCR_TESSDATA_DIR: z.string().min(1).optional(),
  /** Seconds one image may take before the read is abandoned. */
  OCR_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(600).default(60),
  /**
   * Audio transcription (an OpenKeep extra; Keep's web app has none). The full
   * URL of an OpenAI-compatible `/v1/audio/transcriptions` endpoint — a
   * whisper.cpp server, faster-whisper-server, LocalAI… — that the instance
   * owner runs or chooses. Unset means recordings are never sent anywhere.
   */
  TRANSCRIBE_URL: z
    .url()
    .refine((v) => /^https?:\/\//.test(v), 'TRANSCRIBE_URL must start with http:// or https://')
    .optional(),
  /** Sent as `Authorization: Bearer …` when the endpoint wants one. */
  TRANSCRIBE_API_KEY: z.string().min(1).optional(),
  /** The `model` form field; whisper.cpp ignores it, hosted services require it. */
  TRANSCRIBE_MODEL: z.string().min(1).default('whisper-1'),
  /** ISO-639-1 hint (`pt`, `en`…); unset lets the engine detect the language. */
  TRANSCRIBE_LANGUAGE: z
    .string()
    .regex(/^[a-z]{2,3}$/, 'TRANSCRIBE_LANGUAGE must be an ISO-639-1 code such as pt')
    .optional(),
  /** Seconds one recording may take; a CPU-only whisper needs minutes for a long one. */
  TRANSCRIBE_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  /**
   * AI features (all optional, each account opts in). An OpenAI-compatible
   * endpoint — Ollama's `/v1`, OpenAI, vLLM, LM Studio, … — serves the
   * embedding model and, by default, the chat model too. Nothing is
   * configured, and no AI surface exists, until a model is named.
   */
  AI_BASE_URL: z
    .url()
    .refine((v) => /^https?:\/\//.test(v), 'AI_BASE_URL must start with http:// or https://')
    .optional(),
  AI_API_KEY: z.string().min(1).optional(),
  AI_CHAT_MODEL: z.string().min(1).optional(),
  AI_EMBEDDING_MODEL: z.string().min(1).optional(),
  /** `anthropic` sends chat to the Messages API instead; embeddings stay on AI_BASE_URL. */
  AI_CHAT_PROVIDER: z.enum(['openai', 'anthropic']).default('openai'),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_BASE_URL: z
    .url()
    .refine((v) => /^https?:\/\//.test(v), 'ANTHROPIC_BASE_URL must start with http:// or https://')
    .default('https://api.anthropic.com'),
  /** One provider call, retries included. Local models on a CPU need the headroom. */
  AI_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(600).default(90),
  /** Interactive AI requests per account per minute (summaries, lists, searches by meaning). */
  AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(20),
  /**
   * Some embedding models want the task spelled out in the text itself
   * (nomic-embed-text: `search_query: ` / `search_document: `). Sent verbatim.
   */
  AI_EMBEDDING_QUERY_PREFIX: z.string().max(200).optional(),
  AI_EMBEDDING_DOCUMENT_PREFIX: z.string().max(200).optional(),
  /** Cosine similarity a note needs to be found by meaning. Model-dependent. */
  AI_SEMANTIC_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.25),
  /** Similarity a label needs before it is suggested; higher, because a wrong chip is noise. */
  AI_LABEL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.45),
  /** Quiet period after an edit before the note is re-embedded (one call per burst of typing). */
  AI_INDEX_DELAY_SECONDS: z.coerce.number().int().min(0).max(3600).default(30),
  /**
   * Crash and error reports, off unless this is set. A Sentry-compatible DSN
   * (Sentry, or a self-hosted GlitchTip): `https://<key>@host/<project id>`.
   * With it set, unhandled server errors, failed background jobs and errors
   * from the browsers of accounts with OpenKeep extras on that have not
   * opted out are sent there, scrubbed of note content, emails, tokens and
   * cookies (DEPLOYMENT.md).
   * Without it nothing is sent anywhere and the browser never reports.
   */
  ERROR_REPORTING_DSN: z.string().min(1).optional(),
});

/** Where one kind of AI call goes; null in `AiConfig` when the instance has none. */
export interface AiEndpoint {
  /** No trailing slash: `https://api.openai.com/v1`, `http://ollama:11434/v1`. */
  baseUrl: string;
  apiKey: string | undefined;
  model: string;
}

/** The AI provider, resolved and validated; null when no model is configured at all. */
export interface AiConfig {
  chat: (AiEndpoint & { provider: 'openai' | 'anthropic' }) | null;
  embeddings: (AiEndpoint & { queryPrefix: string; documentPrefix: string }) | null;
  timeoutMs: number;
  ratePerMinute: number;
  semanticMinScore: number;
  labelMinScore: number;
  indexDelaySeconds: number;
}

/** Resolve the AI_* variables; throws on a combination that cannot work. */
function resolveAiConfig(cfg: z.infer<typeof EnvSchema>): AiConfig | null {
  const baseUrl = cfg.AI_BASE_URL?.replace(/\/+$/, '');
  const anthropic = cfg.AI_CHAT_PROVIDER === 'anthropic';
  if (cfg.AI_API_KEY !== undefined && baseUrl === undefined) {
    throw new Error('AI_API_KEY needs AI_BASE_URL');
  }
  if (cfg.AI_EMBEDDING_MODEL !== undefined && baseUrl === undefined) {
    throw new Error('AI_EMBEDDING_MODEL needs AI_BASE_URL (an OpenAI-compatible endpoint)');
  }
  if (anthropic && cfg.AI_CHAT_MODEL === undefined) {
    throw new Error('AI_CHAT_PROVIDER=anthropic needs AI_CHAT_MODEL');
  }
  if (anthropic && cfg.ANTHROPIC_API_KEY === undefined) {
    throw new Error('AI_CHAT_PROVIDER=anthropic needs ANTHROPIC_API_KEY');
  }
  if (!anthropic && cfg.AI_CHAT_MODEL !== undefined && baseUrl === undefined) {
    throw new Error('AI_CHAT_MODEL needs AI_BASE_URL (or AI_CHAT_PROVIDER=anthropic)');
  }
  const baseUsed = cfg.AI_EMBEDDING_MODEL !== undefined || (!anthropic && cfg.AI_CHAT_MODEL);
  if (baseUrl !== undefined && !baseUsed) {
    throw new Error('AI_BASE_URL is set but no AI_CHAT_MODEL or AI_EMBEDDING_MODEL uses it');
  }
  if (cfg.AI_CHAT_MODEL === undefined && cfg.AI_EMBEDDING_MODEL === undefined) return null;

  let chat: AiConfig['chat'] = null;
  if (cfg.AI_CHAT_MODEL !== undefined) {
    chat = anthropic
      ? {
          provider: 'anthropic',
          baseUrl: cfg.ANTHROPIC_BASE_URL.replace(/\/+$/, ''),
          apiKey: cfg.ANTHROPIC_API_KEY,
          model: cfg.AI_CHAT_MODEL,
        }
      : {
          provider: 'openai',
          baseUrl: baseUrl as string,
          apiKey: cfg.AI_API_KEY,
          model: cfg.AI_CHAT_MODEL,
        };
  }
  return {
    chat,
    embeddings:
      cfg.AI_EMBEDDING_MODEL === undefined
        ? null
        : {
            baseUrl: baseUrl as string,
            apiKey: cfg.AI_API_KEY,
            model: cfg.AI_EMBEDDING_MODEL,
            queryPrefix: cfg.AI_EMBEDDING_QUERY_PREFIX ?? '',
            documentPrefix: cfg.AI_EMBEDDING_DOCUMENT_PREFIX ?? '',
          },
    timeoutMs: cfg.AI_TIMEOUT_SECONDS * 1000,
    ratePerMinute: cfg.AI_RATE_LIMIT_PER_MINUTE,
    semanticMinScore: cfg.AI_SEMANTIC_MIN_SCORE,
    labelMinScore: cfg.AI_LABEL_MIN_SCORE,
    indexDelaySeconds: cfg.AI_INDEX_DELAY_SECONDS,
  };
}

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

/** Resolved receiver settings; absent when the feature is off on this instance. */
export interface InboundEmailConfig {
  domain: string;
  maxSizeBytes: number;
  smtp: { host: string; port: number; tlsKeyFile?: string; tlsCertFile?: string } | null;
  httpSecret: string | null;
  trustedRelay: string | null;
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
  /** The note-by-email receiver, or null when no adapter is switched on. */
  inbound: InboundEmailConfig | null;
  /** The OIDC provider, resolved from the OIDC_* variables; null when not configured. */
  oidc: OidcConfig | null;
  /** The AI provider, or null when this instance has none (no AI surface at all). */
  ai: AiConfig | null;
  /** Where error reports go, parsed from ERROR_REPORTING_DSN; null = reporting is off. */
  errorReporting: ParsedDsn | null;
};

export interface OidcConfig {
  discoveryUrl: string;
  clientId: string;
  clientSecret: string | undefined;
  scopes: string[];
  label: string;
  accountLinking: 'off' | 'verified-email';
}

/** Better Auth provider id; also the last segment of the callback URL. */
export const OIDC_PROVIDER_ID = 'oidc';

/**
 * Resolves the OIDC_* block, or explains what is wrong with it. A half
 * configured provider fails the boot: a login button that can only error is
 * worse than none.
 */
function resolveOidc(cfg: z.infer<typeof EnvSchema>): OidcConfig | null {
  const location = cfg.OIDC_DISCOVERY_URL ?? cfg.OIDC_ISSUER;
  if (location === undefined && cfg.OIDC_CLIENT_ID === undefined) {
    if (cfg.OIDC_CLIENT_SECRET !== undefined) {
      throw new Error('OIDC_CLIENT_SECRET is set without OIDC_ISSUER and OIDC_CLIENT_ID');
    }
    return null;
  }
  if (location === undefined) {
    throw new Error('OIDC_CLIENT_ID is set but neither OIDC_ISSUER nor OIDC_DISCOVERY_URL is');
  }
  if (cfg.OIDC_CLIENT_ID === undefined) {
    throw new Error('OIDC_ISSUER/OIDC_DISCOVERY_URL is set but OIDC_CLIENT_ID is not');
  }
  const scopes = cfg.OIDC_SCOPES.split(/[\s,]+/).filter(Boolean);
  if (!scopes.includes('openid')) {
    throw new Error('OIDC_SCOPES must include openid');
  }
  if (!scopes.includes('email')) {
    // Better Auth keys accounts by email; a profile without one cannot sign in.
    throw new Error('OIDC_SCOPES must include email');
  }
  const discoveryUrl =
    cfg.OIDC_DISCOVERY_URL ??
    `${(cfg.OIDC_ISSUER ?? '').replace(/\/+$/, '')}/.well-known/openid-configuration`;
  return {
    discoveryUrl,
    clientId: cfg.OIDC_CLIENT_ID,
    clientSecret: cfg.OIDC_CLIENT_SECRET,
    scopes,
    label: cfg.OIDC_BUTTON_LABEL,
    accountLinking: cfg.OIDC_ACCOUNT_LINKING,
  };
}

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
  if (cfg.GOOGLE_TEST_ORIGIN !== undefined && cfg.NODE_ENV === 'production') {
    throw new Error('GOOGLE_TEST_ORIGIN is a test seam and cannot be set in production');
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
  const inbound = resolveInbound(cfg);
  const ai = resolveAiConfig(cfg);
  return {
    ...cfg,
    s3,
    inbound,
    ai,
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
    oidc: resolveOidc(cfg),
    errorReporting:
      cfg.ERROR_REPORTING_DSN === undefined ? null : parseDsn(cfg.ERROR_REPORTING_DSN),
  };
}

function resolveInbound(cfg: z.infer<typeof EnvSchema>): InboundEmailConfig | null {
  const smtpOn = cfg.INBOUND_SMTP_ENABLED;
  const httpOn = cfg.INBOUND_EMAIL_HTTP_SECRET !== undefined;
  if (
    (cfg.INBOUND_SMTP_TLS_KEY_FILE === undefined) !==
    (cfg.INBOUND_SMTP_TLS_CERT_FILE === undefined)
  ) {
    throw new Error(
      'INBOUND_SMTP_TLS_KEY_FILE and INBOUND_SMTP_TLS_CERT_FILE must be set together',
    );
  }
  if (!smtpOn && !httpOn) return null;
  if (cfg.INBOUND_EMAIL_DOMAIN === undefined) {
    throw new Error(
      'INBOUND_EMAIL_DOMAIN is required when INBOUND_SMTP_ENABLED or INBOUND_EMAIL_HTTP_SECRET is set',
    );
  }
  return {
    domain: cfg.INBOUND_EMAIL_DOMAIN.toLowerCase(),
    maxSizeBytes: cfg.INBOUND_EMAIL_MAX_SIZE_MB * 1024 * 1024,
    smtp: smtpOn
      ? {
          host: cfg.INBOUND_SMTP_HOST,
          port: cfg.INBOUND_SMTP_PORT,
          ...(cfg.INBOUND_SMTP_TLS_KEY_FILE !== undefined &&
          cfg.INBOUND_SMTP_TLS_CERT_FILE !== undefined
            ? {
                tlsKeyFile: cfg.INBOUND_SMTP_TLS_KEY_FILE,
                tlsCertFile: cfg.INBOUND_SMTP_TLS_CERT_FILE,
              }
            : {}),
        }
      : null,
    httpSecret: cfg.INBOUND_EMAIL_HTTP_SECRET ?? null,
    trustedRelay: cfg.INBOUND_EMAIL_TRUSTED_RELAY ?? null,
  };
}
