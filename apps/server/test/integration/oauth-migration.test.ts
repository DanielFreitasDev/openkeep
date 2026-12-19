import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { App } from '../../src/app.js';
import { buildApp } from '../../src/app.js';
import { createAuth } from '../../src/auth/auth.js';
import { createDb } from '../../src/db/client.js';
import { migrationsFolder, runMigrations } from '../../src/db/migrate.js';
import { createStorage } from '../../src/lib/storage.js';
import { testConfig } from '../helpers.js';

/** The first migration that knows about the 1.7 provider. */
const FIRST_17_MIGRATION = '0026_oauth-provider';
const RPC_ACCEPT = 'application/json, text/event-stream';
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
const HOUR = 3600_000;

/** A copy of the migrations folder that stops just before the 1.7 provider. */
function preUpgradeFolder(): string {
  const source = migrationsFolder();
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'openkeep-pre-17-'));
  fs.cpSync(source, target, { recursive: true });
  const journalPath = path.join(target, 'meta', '_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const cut = journal.entries.findIndex((e) => e.tag === FIRST_17_MIGRATION);
  expect(cut).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, cut);
  fs.writeFileSync(journalPath, JSON.stringify(journal));
  return target;
}

/**
 * A database as a 1.6 instance left it — one user, two registered clients
 * (public and confidential), consents and live, expired and non-refreshable
 * tokens — then migrated to the current schema, the way a self-hosted install
 * upgrades at boot.
 */
describe('migration 0027: Better Auth 1.6 MCP rows into the 1.7 provider', () => {
  let app: App;
  let client: pg.Client;
  let close: () => Promise<void>;
  let cookie: string;
  const now = Date.now();

  beforeAll(async () => {
    const adminUrl = inject('adminDbUrl');
    const dbName = `m_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${dbName}`;

    await runMigrations(dbUrl.toString(), preUpgradeFolder());

    client = new pg.Client({ connectionString: dbUrl.toString() });
    await client.connect();
    const at = (ms: number) => new Date(now + ms);
    await client.query(
      `INSERT INTO "user" (id, name, email, email_verified) VALUES ('u1', 'Legacy', 'legacy@example.com', true)`,
    );
    await client.query(
      `INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES ('a1', 'u1', 'credential', 'u1', $1)`,
      [await hashPassword('password-123')],
    );
    await client.query(
      `INSERT INTO oauth_application (id, name, client_id, client_secret, redirect_urls, type, user_id)
       VALUES
         ('app-pub', 'Claude Code', 'pubClient', '', 'http://localhost:33418/callback', 'public', NULL),
         ('app-conf', 'Claude', 'confClient', 'confSecretValue', 'https://claude.ai/api/mcp/auth_callback, https://claude.com/api/mcp/auth_callback', 'web', NULL),
         ('app-off', 'Turned off', 'offClient', 'x', 'https://off.example/cb', 'web', NULL)`,
    );
    await client.query(`UPDATE oauth_application SET disabled = true WHERE id = 'app-off'`);
    await client.query(
      `INSERT INTO oauth_consent (id, client_id, user_id, scopes, consent_given, created_at)
       VALUES
         ('c-old', 'confClient', 'u1', 'openid', true, $1),
         ('c-new', 'confClient', 'u1', 'openid offline_access', true, $2),
         ('c-pub', 'pubClient', 'u1', 'openid offline_access', true, $2),
         ('c-off', 'offClient', 'u1', 'openid', false, $2)`,
      [at(-48 * HOUR), at(-HOUR)],
    );
    await client.query(
      `INSERT INTO oauth_access_token
         (id, access_token, refresh_token, access_token_expires_at, refresh_token_expires_at, client_id, user_id, scopes)
       VALUES
         ('t-pub', 'pubAccessLive', 'pubRefreshLive', $1, $2, 'pubClient', 'u1', 'openid offline_access'),
         ('t-conf', 'confAccessExpired', 'confRefreshLive', $3, $2, 'confClient', 'u1', 'openid offline_access'),
         ('t-dead', 'deadAccess', 'deadRefresh', $3, $3, 'pubClient', 'u1', 'openid offline_access'),
         ('t-noff', 'noOfflineAccess', 'noOfflineRefresh', $1, $2, 'pubClient', 'u1', 'openid')`,
      [at(HOUR), at(7 * 24 * HOUR), at(-HOUR)],
    );

    await runMigrations(dbUrl.toString());

    const config = testConfig({
      DATABASE_URL: dbUrl.toString(),
      STORAGE_DIR: path.join(os.tmpdir(), `openkeep-test-storage-${dbName}`),
    });
    const { pool, db } = createDb(config.DATABASE_URL);
    const storage = createStorage(config);
    await storage.init();
    app = await buildApp(config, { db, pool, auth: createAuth(config, db), storage });
    close = async () => {
      await app.close();
      await pool.end();
    };

    const signIn = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      payload: { email: 'legacy@example.com', password: 'password-123' },
    });
    expect(signIn.statusCode, signIn.body).toBe(200);
    cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  });

  afterAll(async () => {
    await client?.end();
    await close?.();
  });

  const listTools = (accessToken: string) =>
    app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: {
        accept: RPC_ACCEPT,
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });

  it('copies every registered client, public and confidential', async () => {
    const { rows } = await client.query(
      `SELECT client_id, client_secret, token_endpoint_auth_method, application_type,
              redirect_uris, disabled, require_pkce, scopes
         FROM oauth_client ORDER BY client_id`,
    );
    expect(rows).toEqual([
      {
        client_id: 'confClient',
        client_secret: 'legacy-plain:confSecretValue',
        token_endpoint_auth_method: 'client_secret_basic',
        application_type: 'web',
        redirect_uris: [
          'https://claude.ai/api/mcp/auth_callback',
          'https://claude.com/api/mcp/auth_callback',
        ],
        disabled: false,
        require_pkce: true,
        scopes: ['openid', 'profile', 'email', 'offline_access'],
      },
      expect.objectContaining({ client_id: 'offClient', disabled: true }),
      {
        client_id: 'pubClient',
        client_secret: null,
        token_endpoint_auth_method: 'none',
        application_type: 'native',
        redirect_uris: ['http://localhost:33418/callback'],
        disabled: false,
        require_pkce: true,
        scopes: ['openid', 'profile', 'email', 'offline_access'],
      },
    ]);
  });

  it('copies given consents, newest per client, and shows them as connections', async () => {
    const { rows } = await client.query(
      'SELECT id, client_id, scopes FROM oauth_consent_v2 ORDER BY client_id',
    );
    expect(rows).toEqual([
      { id: 'c-new', client_id: 'confClient', scopes: ['openid', 'offline_access'] },
      { id: 'c-pub', client_id: 'pubClient', scopes: ['openid', 'offline_access'] },
    ]);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/oauth/connections',
      headers: { cookie },
    });
    expect(listed.statusCode).toBe(200);
    expect(
      listed
        .json()
        .map((c: { name: string }) => c.name)
        .sort(),
    ).toEqual(['Claude', 'Claude Code']);
  });

  it('keeps a live access token working and drops the expired ones', async () => {
    expect((await listTools('pubAccessLive')).statusCode).toBe(200);
    // A pre-upgrade token that already expired stays expired.
    expect((await listTools('confAccessExpired')).statusCode).toBe(401);
    expect((await listTools('deadAccess')).statusCode).toBe(401);
    // Stored as digests now, never in the clear.
    const { rows } = await client.query(
      `SELECT token FROM oauth_access_token_v2 UNION ALL SELECT token FROM oauth_refresh_token`,
    );
    for (const { token } of rows) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('refreshes a public client on the path it cached from 1.6', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/mcp/token',
      headers: FORM,
      payload: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: 'pubRefreshLive',
        client_id: 'pubClient',
      }).toString(),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await listTools(res.json().access_token)).statusCode).toBe(200);
  });

  it('refreshes a confidential client with its secret in the form body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: FORM,
      payload: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: 'confRefreshLive',
        client_id: 'confClient',
        client_secret: 'confSecretValue',
      }).toString(),
    });
    expect(res.statusCode, res.body).toBe(200);
    const next = res.json();
    expect((await listTools(next.access_token)).statusCode).toBe(200);

    // …and in the Basic header, the 1.6 default, on the rotated refresh token.
    const basic = Buffer.from('confClient:confSecretValue').toString('base64');
    const again = await app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: { ...FORM, authorization: `Basic ${basic}` },
      payload: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: next.refresh_token,
      }).toString(),
    });
    expect(again.statusCode, again.body).toBe(200);
  });

  it('refuses a confidential client with the wrong secret', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: FORM,
      payload: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: 'confRefreshLive',
        client_id: 'confClient',
        client_secret: 'not-the-secret',
      }).toString(),
    });
    expect(res.statusCode).toBe(401);
  });

  it('does not carry a refresh token 1.6 would not have honored', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: FORM,
      payload: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: 'noOfflineRefresh',
        client_id: 'pubClient',
      }).toString(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_grant');
  });

  it('leaves the 1.6 tables in place, untouched', async () => {
    const counts = await client.query(
      `SELECT (SELECT count(*) FROM oauth_application)::int AS apps,
              (SELECT count(*) FROM oauth_consent)::int AS consents,
              (SELECT count(*) FROM oauth_access_token)::int AS tokens`,
    );
    expect(counts.rows[0]).toEqual({ apps: 3, consents: 4, tokens: 4 });
  });
});
