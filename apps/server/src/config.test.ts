import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  APP_URL: 'http://localhost:5173',
};

describe('loadConfig', () => {
  it('accepts a minimal valid environment and applies defaults', () => {
    const cfg = loadConfig({ ...valid });
    expect(cfg.PORT).toBe(3000);
    expect(cfg.NODE_ENV).toBe('development');
    expect(cfg.isDev).toBe(true);
    expect(cfg.LOG_LEVEL).toBe('info');
  });

  it('defaults trash retention to Keep parity and takes a valid override', () => {
    expect(loadConfig({ ...valid }).TRASH_RETENTION_DAYS).toBe(7);
    expect(loadConfig({ ...valid, TRASH_RETENTION_DAYS: '30' }).TRASH_RETENTION_DAYS).toBe(30);
  });

  // A zero or fractional window would silently purge on the next hourly run.
  it('rejects a trash retention that is not a positive whole number of days', () => {
    expect(() => loadConfig({ ...valid, TRASH_RETENTION_DAYS: '0' })).toThrow(
      /TRASH_RETENTION_DAYS/,
    );
    expect(() => loadConfig({ ...valid, TRASH_RETENTION_DAYS: '1.5' })).toThrow(
      /TRASH_RETENTION_DAYS/,
    );
  });

  // Ten years is the ceiling: past it a typo (an extra zero) keeps deleted
  // notes on disk for what is effectively forever.
  it('caps the trash retention at 3650 days', () => {
    expect(loadConfig({ ...valid, TRASH_RETENTION_DAYS: '3650' }).TRASH_RETENTION_DAYS).toBe(3650);
    expect(() => loadConfig({ ...valid, TRASH_RETENTION_DAYS: '3651' })).toThrow(
      /TRASH_RETENTION_DAYS/,
    );
    expect(() => loadConfig({ ...valid, TRASH_RETENTION_DAYS: '-7' })).toThrow(
      /TRASH_RETENTION_DAYS/,
    );
  });

  it('leaves the scheduled backup off unless a cron is given', () => {
    const off = loadConfig({ ...valid });
    expect(off.BACKUP_CRON).toBeUndefined();
    expect(off.BACKUP_KEEP).toBe(7);
    const on = loadConfig({ ...valid, BACKUP_CRON: '0 4 * * *', BACKUP_KEEP: '3' });
    expect(on.BACKUP_CRON).toBe('0 4 * * *');
    expect(on.BACKUP_KEEP).toBe(3);
  });

  // A cron that never fires is indistinguishable from "backups are running".
  it('rejects a cron that is not five fields', () => {
    expect(() => loadConfig({ ...valid, BACKUP_CRON: 'daily' })).toThrow(/BACKUP_CRON/);
    expect(() => loadConfig({ ...valid, BACKUP_CRON: '0 4 * *' })).toThrow(/BACKUP_CRON/);
  });

  it('leaves storage uncapped unless a quota is given, and takes it in megabytes', () => {
    expect(loadConfig({ ...valid }).storageQuotaBytes).toBeNull();
    expect(loadConfig({ ...valid, USER_STORAGE_QUOTA_MB: '2048' }).storageQuotaBytes).toBe(
      2048 * 1024 * 1024,
    );
  });

  // A zero or fractional quota would refuse every upload, or round to one.
  it('rejects a quota that is not a positive whole number of megabytes', () => {
    expect(() => loadConfig({ ...valid, USER_STORAGE_QUOTA_MB: '0' })).toThrow(
      /USER_STORAGE_QUOTA_MB/,
    );
    expect(() => loadConfig({ ...valid, USER_STORAGE_QUOTA_MB: '0.5' })).toThrow(
      /USER_STORAGE_QUOTA_MB/,
    );
  });

  it('rejects a missing DATABASE_URL with a readable message', () => {
    const { DATABASE_URL: _omitted, ...rest } = valid;
    expect(() => loadConfig(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects secrets shorter than 32 chars', () => {
    expect(() => loadConfig({ ...valid, BETTER_AUTH_SECRET: 'short' })).toThrow(/32 characters/);
  });

  it('rejects a non-URL APP_URL', () => {
    expect(() => loadConfig({ ...valid, APP_URL: 'not a url' })).toThrow(/APP_URL/);
  });

  it('requires OAuth id+secret pairs to be set together', () => {
    expect(() => loadConfig({ ...valid, GOOGLE_CLIENT_ID: 'id-only' })).toThrow(/together/);
  });

  it('takes a fake Google origin outside production, without its trailing slash', () => {
    const cfg = loadConfig({ ...valid, GOOGLE_TEST_ORIGIN: 'http://127.0.0.1:4555/' });
    expect(cfg.GOOGLE_TEST_ORIGIN).toBe('http://127.0.0.1:4555');
  });

  it('refuses the fake Google origin in production', () => {
    expect(() =>
      loadConfig({ ...valid, NODE_ENV: 'production', GOOGLE_TEST_ORIGIN: 'http://127.0.0.1:4555' }),
    ).toThrow(/GOOGLE_TEST_ORIGIN/);
  });

  it('treats empty-string env vars as unset', () => {
    const cfg = loadConfig({
      ...valid,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      SMTP_URL: '',
    });
    expect(cfg.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(cfg.SMTP_URL).toBeUndefined();
  });

  describe('note by email', () => {
    const smtp = {
      ...valid,
      INBOUND_EMAIL_DOMAIN: 'Notes.Example.com',
      INBOUND_SMTP_ENABLED: 'true',
    };

    it('is off unless an adapter is switched on', () => {
      expect(loadConfig({ ...valid }).inbound).toBeNull();
      expect(
        loadConfig({ ...valid, INBOUND_EMAIL_DOMAIN: 'notes.example.com' }).inbound,
      ).toBeNull();
    });

    it('resolves the SMTP adapter with defaults and a lowercased domain', () => {
      expect(loadConfig(smtp).inbound).toEqual({
        domain: 'notes.example.com',
        maxSizeBytes: 15 * 1024 * 1024,
        smtp: { host: '0.0.0.0', port: 2525 },
        httpSecret: null,
        trustedRelay: null,
      });
    });

    it('resolves the HTTP adapter alone, and both together', () => {
      const secret = 's'.repeat(32);
      const http = loadConfig({
        ...valid,
        INBOUND_EMAIL_DOMAIN: 'notes.example.com',
        INBOUND_EMAIL_HTTP_SECRET: secret,
        INBOUND_EMAIL_TRUSTED_RELAY: 'mx.relay.test',
        INBOUND_EMAIL_MAX_SIZE_MB: '2',
      }).inbound;
      expect(http).toMatchObject({
        smtp: null,
        httpSecret: secret,
        trustedRelay: 'mx.relay.test',
        maxSizeBytes: 2 * 1024 * 1024,
      });
      expect(loadConfig({ ...smtp, INBOUND_EMAIL_HTTP_SECRET: secret }).inbound).toMatchObject({
        smtp: { port: 2525 },
        httpSecret: secret,
      });
    });

    it('carries the STARTTLS files through, and wants both or neither', () => {
      expect(
        loadConfig({
          ...smtp,
          INBOUND_SMTP_TLS_KEY_FILE: '/tls/key.pem',
          INBOUND_SMTP_TLS_CERT_FILE: '/tls/cert.pem',
        }).inbound?.smtp,
      ).toMatchObject({ tlsKeyFile: '/tls/key.pem', tlsCertFile: '/tls/cert.pem' });
      expect(() => loadConfig({ ...smtp, INBOUND_SMTP_TLS_KEY_FILE: '/tls/key.pem' })).toThrow(
        /TLS_KEY_FILE and INBOUND_SMTP_TLS_CERT_FILE/,
      );
    });

    it('refuses an enabled receiver with no domain, a bad domain, a short secret or a wild size', () => {
      expect(() => loadConfig({ ...valid, INBOUND_SMTP_ENABLED: 'true' })).toThrow(
        /INBOUND_EMAIL_DOMAIN is required/,
      );
      expect(() => loadConfig({ ...smtp, INBOUND_EMAIL_DOMAIN: 'user@example.com' })).toThrow(
        /INBOUND_EMAIL_DOMAIN/,
      );
      expect(() => loadConfig({ ...smtp, INBOUND_EMAIL_HTTP_SECRET: 'too-short' })).toThrow(
        /INBOUND_EMAIL_HTTP_SECRET/,
      );
      expect(() => loadConfig({ ...smtp, INBOUND_EMAIL_MAX_SIZE_MB: '0' })).toThrow(
        /INBOUND_EMAIL_MAX_SIZE_MB/,
      );
      expect(() => loadConfig({ ...smtp, INBOUND_SMTP_PORT: '70000' })).toThrow(
        /INBOUND_SMTP_PORT/,
      );
    });
  });
});

describe('loadConfig — attachment storage', () => {
  const s3 = {
    ...valid,
    STORAGE_DRIVER: 's3',
    S3_BUCKET: 'openkeep-files',
    S3_ENDPOINT: 'http://minio:9000',
    S3_ACCESS_KEY_ID: 'key',
    S3_SECRET_ACCESS_KEY: 'secret',
  };

  it('keeps the disk driver as the default and needs no S3 variable', () => {
    const cfg = loadConfig({ ...valid });
    expect(cfg.STORAGE_DRIVER).toBe('disk');
    expect(cfg.s3).toBeNull();
    expect(cfg.BACKUP_TARGET).toBe('dir');
  });

  it('resolves the S3 connection, defaulting to path-style when an endpoint is given', () => {
    expect(loadConfig(s3).s3).toEqual({
      endpoint: 'http://minio:9000',
      region: 'us-east-1',
      bucket: 'openkeep-files',
      credentials: { accessKeyId: 'key', secretAccessKey: 'secret' },
      forcePathStyle: true,
      keyPrefix: '',
    });
    // Plain AWS: no endpoint, virtual-hosted style, credentials from the default chain.
    const aws = loadConfig({
      ...valid,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'b-1',
      S3_REGION: 'sa-east-1',
    });
    expect(aws.s3).toMatchObject({
      endpoint: undefined,
      region: 'sa-east-1',
      credentials: undefined,
      forcePathStyle: false,
    });
    expect(loadConfig({ ...s3, S3_FORCE_PATH_STYLE: 'false' }).s3?.forcePathStyle).toBe(false);
  });

  it('fails fast on an incomplete or contradictory S3 setup', () => {
    expect(() => loadConfig({ ...valid, STORAGE_DRIVER: 's3' })).toThrow(/needs S3_BUCKET/);
    expect(() => loadConfig({ ...s3, S3_SECRET_ACCESS_KEY: undefined })).toThrow(/together/);
    expect(() => loadConfig({ ...s3, S3_ENDPOINT: 'minio:9000' })).toThrow(/S3_ENDPOINT/);
    expect(() => loadConfig({ ...s3, S3_BUCKET: 'Not_A_Bucket' })).toThrow(/S3_BUCKET/);
    expect(() => loadConfig({ ...s3, STORAGE_DRIVER: 'ftp' })).toThrow(/STORAGE_DRIVER/);
    expect(() => loadConfig({ ...s3, S3_FORCE_PATH_STYLE: 'yes' })).toThrow(/S3_FORCE_PATH_STYLE/);
  });

  it('keeps the S3 variables usable for the migration tool while the driver is still disk', () => {
    const cfg = loadConfig({ ...s3, STORAGE_DRIVER: undefined });
    expect(cfg.STORAGE_DRIVER).toBe('disk');
    expect(cfg.s3?.bucket).toBe('openkeep-files');
  });

  it('normalizes the key prefix and refuses one that climbs out', () => {
    expect(loadConfig({ ...s3, S3_KEY_PREFIX: '/prod//openkeep/' }).s3?.keyPrefix).toBe(
      'prod/openkeep/',
    );
    expect(loadConfig({ ...s3, S3_KEY_PREFIX: '/' }).s3?.keyPrefix).toBe('');
    expect(() => loadConfig({ ...s3, S3_KEY_PREFIX: 'a/../b' })).toThrow(/S3_KEY_PREFIX/);
  });

  it('puts backups in the bucket only when attachments are there too', () => {
    expect(loadConfig({ ...s3, BACKUP_TARGET: 'bucket' }).BACKUP_TARGET).toBe('bucket');
    expect(() => loadConfig({ ...valid, BACKUP_TARGET: 'bucket' })).toThrow(
      /needs STORAGE_DRIVER=s3/,
    );
  });

  describe('AI provider', () => {
    it('leaves AI off when no model is named', () => {
      expect(loadConfig({ ...valid }).ai).toBeNull();
    });

    it('resolves an OpenAI-compatible endpoint for chat and embeddings', () => {
      const cfg = loadConfig({
        ...valid,
        AI_BASE_URL: 'http://127.0.0.1:11434/v1/',
        AI_CHAT_MODEL: 'qwen3:4b',
        AI_EMBEDDING_MODEL: 'embeddinggemma',
        AI_EMBEDDING_QUERY_PREFIX: 'task: search result | query: ',
      }).ai;
      expect(cfg?.chat).toEqual({
        provider: 'openai',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: undefined,
        model: 'qwen3:4b',
      });
      expect(cfg?.embeddings).toMatchObject({
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'embeddinggemma',
        queryPrefix: 'task: search result | query: ',
        documentPrefix: '',
      });
      expect(cfg?.timeoutMs).toBe(90_000);
      expect(cfg?.ratePerMinute).toBe(20);
    });

    it('takes embeddings alone, with chat off', () => {
      const cfg = loadConfig({
        ...valid,
        AI_BASE_URL: 'https://api.openai.com/v1',
        AI_API_KEY: 'sk-x',
        AI_EMBEDDING_MODEL: 'text-embedding-3-small',
      }).ai;
      expect(cfg?.chat).toBeNull();
      expect(cfg?.embeddings?.apiKey).toBe('sk-x');
    });

    it('sends chat to Anthropic while embeddings stay OpenAI-compatible', () => {
      const cfg = loadConfig({
        ...valid,
        AI_CHAT_PROVIDER: 'anthropic',
        ANTHROPIC_API_KEY: 'ak',
        AI_CHAT_MODEL: 'claude-sonnet-5-5',
        AI_BASE_URL: 'http://ollama:11434/v1',
        AI_EMBEDDING_MODEL: 'embeddinggemma',
      }).ai;
      expect(cfg?.chat).toEqual({
        provider: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ak',
        model: 'claude-sonnet-5-5',
      });
      expect(cfg?.embeddings?.baseUrl).toBe('http://ollama:11434/v1');
    });

    it.each([
      [{ AI_CHAT_MODEL: 'm' }, /AI_CHAT_MODEL needs AI_BASE_URL/],
      [{ AI_EMBEDDING_MODEL: 'm' }, /AI_EMBEDDING_MODEL needs AI_BASE_URL/],
      [{ AI_API_KEY: 'k' }, /AI_API_KEY needs AI_BASE_URL/],
      [{ AI_BASE_URL: 'http://x/v1' }, /no AI_CHAT_MODEL or AI_EMBEDDING_MODEL/],
      [{ AI_BASE_URL: 'ftp://x/v1', AI_CHAT_MODEL: 'm' }, /AI_BASE_URL must start with http/],
      [{ AI_CHAT_PROVIDER: 'anthropic', AI_CHAT_MODEL: 'm' }, /needs ANTHROPIC_API_KEY/],
      [{ AI_CHAT_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' }, /needs AI_CHAT_MODEL/],
      [{ AI_CHAT_PROVIDER: 'gemini' }, /AI_CHAT_PROVIDER/],
      [
        { AI_BASE_URL: 'http://x/v1', AI_CHAT_MODEL: 'm', AI_TIMEOUT_SECONDS: '0' },
        /AI_TIMEOUT_SECONDS/,
      ],
      [
        { AI_BASE_URL: 'http://x/v1', AI_EMBEDDING_MODEL: 'm', AI_SEMANTIC_MIN_SCORE: '2' },
        /AI_SEMANTIC_MIN_SCORE/,
      ],
    ])('refuses %o at boot', (env, message) => {
      expect(() => loadConfig({ ...valid, ...env })).toThrow(message);
    });
  });
});

describe('loadConfig — single sign-on', () => {
  describe('OIDC sign-in', () => {
    const oidc = { OIDC_CLIENT_ID: 'openkeep', OIDC_CLIENT_SECRET: 's3cret' };

    it('is off unless configured', () => {
      expect(loadConfig({ ...valid }).oidc).toBeNull();
    });

    it('derives the discovery URL from the issuer and applies defaults', () => {
      const cfg = loadConfig({ ...valid, ...oidc, OIDC_ISSUER: 'https://sso.example.com/app/' });
      expect(cfg.oidc).toEqual({
        discoveryUrl: 'https://sso.example.com/app/.well-known/openid-configuration',
        clientId: 'openkeep',
        clientSecret: 's3cret',
        scopes: ['openid', 'profile', 'email'],
        label: 'SSO',
        accountLinking: 'off',
      });
    });

    it('takes an explicit discovery URL, scopes, label, linking policy and no secret', () => {
      const cfg = loadConfig({
        ...valid,
        OIDC_CLIENT_ID: 'public',
        OIDC_DISCOVERY_URL: 'https://id.example.com/.well-known/openid-configuration',
        OIDC_SCOPES: 'openid email,groups',
        OIDC_BUTTON_LABEL: 'Pocket ID',
        OIDC_ACCOUNT_LINKING: 'verified-email',
      });
      expect(cfg.oidc).toMatchObject({
        discoveryUrl: 'https://id.example.com/.well-known/openid-configuration',
        clientSecret: undefined,
        scopes: ['openid', 'email', 'groups'],
        label: 'Pocket ID',
        accountLinking: 'verified-email',
      });
    });

    it('fails the boot on a half-configured provider', () => {
      expect(() => loadConfig({ ...valid, ...oidc })).toThrow(/OIDC_ISSUER/);
      expect(() => loadConfig({ ...valid, OIDC_ISSUER: 'https://sso.example.com' })).toThrow(
        /OIDC_CLIENT_ID/,
      );
      expect(() => loadConfig({ ...valid, OIDC_CLIENT_SECRET: 'orphan' })).toThrow(
        /OIDC_CLIENT_SECRET/,
      );
      expect(() => loadConfig({ ...valid, ...oidc, OIDC_ISSUER: 'not a url' })).toThrow(
        /OIDC_ISSUER/,
      );
      expect(() =>
        loadConfig({ ...valid, ...oidc, OIDC_ISSUER: 'https://a.example', OIDC_SCOPES: 'email' }),
      ).toThrow(/openid/);
      expect(() =>
        loadConfig({ ...valid, ...oidc, OIDC_ISSUER: 'https://a.example', OIDC_SCOPES: 'openid' }),
      ).toThrow(/email/);
      expect(() =>
        loadConfig({
          ...valid,
          ...oidc,
          OIDC_ISSUER: 'https://a.example',
          OIDC_ACCOUNT_LINKING: 'always',
        }),
      ).toThrow(/OIDC_ACCOUNT_LINKING/);
    });

    it('reads DISABLE_PASSWORD_SIGNUP as a switch', () => {
      expect(loadConfig({ ...valid }).DISABLE_PASSWORD_SIGNUP).toBe(false);
      expect(
        loadConfig({ ...valid, DISABLE_PASSWORD_SIGNUP: 'true' }).DISABLE_PASSWORD_SIGNUP,
      ).toBe(true);
    });
  });

  describe('error reporting', () => {
    it('is off by default', () => {
      expect(loadConfig({ ...valid }).errorReporting).toBeNull();
    });

    it('parses a Sentry-compatible DSN into its envelope endpoint', () => {
      const cfg = loadConfig({ ...valid, ERROR_REPORTING_DSN: 'https://k@glitch.example.com/3' });
      expect(cfg.errorReporting?.envelopeUrl).toBe('https://glitch.example.com/api/3/envelope/');
    });

    it('fails the boot on a DSN that cannot work, rather than reporting nowhere', () => {
      expect(() =>
        loadConfig({ ...valid, ERROR_REPORTING_DSN: 'https://glitch.example.com/3' }),
      ).toThrow(/public key/);
    });
  });
});
