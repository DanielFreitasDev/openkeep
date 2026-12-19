import type { GoogleFeature, GoogleIntegration } from '@openkeep/shared';
import { GOOGLE_SCOPES } from '@openkeep/shared';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { account } from '../../db/schema/auth.js';
import { userSettings } from '../../db/schema/settings.js';
import { errors } from '../../lib/errors.js';
import {
  GOOGLE_REVOKE_URL,
  GOOGLE_TOKEN_URL,
  googleErrorReason,
  googleFetch,
  googleNotConnected,
  googleUnavailable,
} from './http.js';

/**
 * The Google grant behind the integrations is Better Auth's own `account` row
 * for the `google` provider — the one a Google sign-in created, or the one
 * `linkSocial` adds when a password account connects Google. Better Auth
 * writes its tokens encrypted (`encryptOAuthTokens`); this module refreshes and
 * revokes them itself, because Better Auth's own refresh swallows the
 * difference between "Google revoked the grant" and "Google is down", and the
 * person needs to hear which one it was.
 */

export interface GoogleDeps {
  db: Db;
  config: Config;
}

type AccountRow = typeof account.$inferSelect;

const INTEGRATION_SCOPES: readonly string[] = Object.values(GOOGLE_SCOPES);

/** An access token this close to expiry is refreshed rather than used. */
const EXPIRY_MARGIN_MS = 60_000;

export function googleConfigured(config: Config): boolean {
  return config.GOOGLE_CLIENT_ID !== undefined && config.GOOGLE_CLIENT_SECRET !== undefined;
}

function assertConfigured(config: Config): void {
  if (!googleConfigured(config)) throw errors.notFound('Google is not configured on this instance');
}

/** Better Auth joins granted scopes with commas; Google itself uses spaces. */
export function parseScopes(scope: string | null | undefined): string[] {
  return (scope ?? '').split(/[\s,]+/).filter((s) => s !== '');
}

/** Mirrors Better Auth's own test, so tokens written before encryption still read. */
function looksEncrypted(token: string): boolean {
  return token.startsWith('$ba$') || (token.length % 2 === 0 && /^[0-9a-f]+$/i.test(token));
}

async function openToken(config: Config, stored: string | null): Promise<string | null> {
  if (!stored) return null;
  if (!looksEncrypted(stored)) return stored;
  return symmetricDecrypt({ key: config.BETTER_AUTH_SECRET, data: stored });
}

function sealToken(config: Config, token: string): Promise<string> {
  return symmetricEncrypt({ key: config.BETTER_AUTH_SECRET, data: token });
}

async function googleAccount(db: Db, userId: string): Promise<AccountRow | undefined> {
  const [row] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'google')))
    .orderBy(desc(account.updatedAt))
    .limit(1);
  return row;
}

function hasFreshAccessToken(row: AccountRow, now = Date.now()): boolean {
  return (
    row.accessToken !== null &&
    row.accessTokenExpiresAt !== null &&
    row.accessTokenExpiresAt.getTime() - now > EXPIRY_MARGIN_MS
  );
}

function usable(row: AccountRow): boolean {
  return row.refreshToken !== null || hasFreshAccessToken(row);
}

async function tasksSyncSetting(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ on: userSettings.googleTasksSync })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row?.on ?? false;
}

export async function getGoogleIntegration(
  { db, config }: GoogleDeps,
  userId: string,
): Promise<GoogleIntegration> {
  if (!googleConfigured(config)) {
    return {
      available: false,
      status: 'disconnected',
      docs: false,
      tasks: false,
      tasksSync: false,
    };
  }
  const row = await googleAccount(db, userId);
  const scopes = row ? parseScopes(row.scope) : [];
  const granted = scopes.filter((s) => INTEGRATION_SCOPES.includes(s));
  const ok = row !== undefined && usable(row);
  const status = granted.length === 0 ? 'disconnected' : ok ? 'connected' : 'reconnect';
  return {
    available: true,
    status,
    docs: ok && scopes.includes(GOOGLE_SCOPES.docs),
    tasks: ok && scopes.includes(GOOGLE_SCOPES.tasks),
    tasksSync: scopes.includes(GOOGLE_SCOPES.tasks) && (await tasksSyncSetting(db, userId)),
  };
}

/** Google said the grant is gone: drop the tokens, keep the scopes so the UI says "reconnect". */
async function forgetTokens(db: Db, accountId: string): Promise<void> {
  await db
    .update(account)
    .set({ accessToken: null, refreshToken: null, accessTokenExpiresAt: null })
    .where(eq(account.id, accountId));
}

interface TokenResponse {
  access_token?: unknown;
  expires_in?: unknown;
  refresh_token?: unknown;
  scope?: unknown;
}

async function refresh(deps: GoogleDeps, row: AccountRow): Promise<AccountRow> {
  const { db, config } = deps;
  const refreshToken = await openToken(config, row.refreshToken);
  if (!refreshToken) throw googleNotConnected('The Google grant expired; connect again');
  const res = await googleFetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.GOOGLE_CLIENT_ID ?? '',
      client_secret: config.GOOGLE_CLIENT_SECRET ?? '',
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  if (!res.ok) {
    const reason = await googleErrorReason(res);
    // invalid_grant: revoked at myaccount.google.com, expired (a Testing-mode
    // consent screen ends refresh tokens after 7 days), or the password changed.
    if (reason === 'invalid_grant') {
      await forgetTokens(db, row.id);
      throw googleNotConnected('Google no longer accepts this connection; connect again');
    }
    throw googleUnavailable(`Google refused to refresh the access token (${res.status})`);
  }
  const body = (await res.json()) as TokenResponse;
  if (typeof body.access_token !== 'string') {
    throw googleUnavailable('Google sent a token response without an access token');
  }
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 3600;
  const [updated] = await db
    .update(account)
    .set({
      accessToken: await sealToken(config, body.access_token),
      accessTokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
      ...(typeof body.refresh_token === 'string'
        ? { refreshToken: await sealToken(config, body.refresh_token) }
        : {}),
      // What this token can actually do — authoritative over what was asked.
      ...(typeof body.scope === 'string' ? { scope: parseScopes(body.scope).join(',') } : {}),
    })
    .where(eq(account.id, row.id))
    .returning();
  if (!updated) throw googleNotConnected('The Google connection was removed');
  return updated;
}

/**
 * A valid access token for one integration, refreshed when it is about to
 * expire (or when Google just answered 401 to it: `force`).
 */
export async function googleAccessToken(
  deps: GoogleDeps,
  userId: string,
  feature: GoogleFeature,
  opts: { force?: boolean } = {},
): Promise<string> {
  assertConfigured(deps.config);
  const scope = GOOGLE_SCOPES[feature];
  let row = await googleAccount(deps.db, userId);
  if (!row || !parseScopes(row.scope).includes(scope)) {
    throw googleNotConnected(`Google access for ${feature} has not been granted`);
  }
  if (opts.force || !hasFreshAccessToken(row)) row = await refresh(deps, row);
  if (!parseScopes(row.scope).includes(scope)) {
    throw googleNotConnected(`Google access for ${feature} has not been granted`);
  }
  const token = await openToken(deps.config, row.accessToken);
  if (!token) throw googleNotConnected('The Google grant expired; connect again');
  return token;
}

/**
 * Runs one Google call with a bearer token; a 401 (the token was revoked or
 * rotated behind our back) earns exactly one refresh and retry.
 */
export async function withGoogleToken(
  deps: GoogleDeps,
  userId: string,
  feature: GoogleFeature,
  call: (token: string) => Promise<Response>,
): Promise<Response> {
  const res = await call(await googleAccessToken(deps, userId, feature));
  if (res.status !== 401) return res;
  return call(await googleAccessToken(deps, userId, feature, { force: true }));
}

/**
 * Disconnect: revoke the grant at Google (which ends every token Google gave
 * this OpenKeep instance for the account), forget the tokens, drop the
 * integration scopes and switch the Tasks sync off. The account row itself
 * stays — it may be how the person signs in — and a later Google sign-in
 * simply starts a fresh grant.
 */
export async function disconnectGoogle(deps: GoogleDeps, userId: string): Promise<void> {
  const { db, config } = deps;
  assertConfigured(config);
  const row = await googleAccount(db, userId);
  if (row) {
    const token =
      (await openToken(config, row.refreshToken)) ?? (await openToken(config, row.accessToken));
    if (token) {
      // Best effort: a grant Google already dropped answers 400, and a Google
      // that cannot be reached must not keep the person connected here.
      await googleFetch(GOOGLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      }).catch(() => undefined);
    }
    await db
      .update(account)
      .set({
        accessToken: null,
        refreshToken: null,
        accessTokenExpiresAt: null,
        scope: parseScopes(row.scope)
          .filter((s) => !INTEGRATION_SCOPES.includes(s))
          .join(','),
      })
      .where(eq(account.id, row.id));
  }
  await db
    .update(userSettings)
    .set({ googleTasksSync: false })
    .where(eq(userSettings.userId, userId));
}

/** Turning the sync on proves the Tasks grant first: a switch that cannot work stays off. */
export async function setGoogleTasksSync(
  deps: GoogleDeps,
  userId: string,
  enabled: boolean,
): Promise<void> {
  assertConfigured(deps.config);
  if (enabled) await googleAccessToken(deps, userId, 'tasks');
  await deps.db
    .insert(userSettings)
    .values({ userId, googleTasksSync: enabled })
    .onConflictDoUpdate({ target: userSettings.userId, set: { googleTasksSync: enabled } });
}
