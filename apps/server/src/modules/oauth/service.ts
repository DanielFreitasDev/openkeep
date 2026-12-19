import { createHash } from 'node:crypto';
import type { OauthClient, OauthConnection } from '@openkeep/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { SessionUser } from '../../auth/auth.js';
import { mcpResource } from '../../auth/auth.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { session, user } from '../../db/schema/auth.js';
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from '../../db/schema/oauth.js';
import { errors } from '../../lib/errors.js';

export interface OAuthGrant {
  user: SessionUser;
  /** The registered client the token was issued to. */
  clientId: string;
  /** Display name from dynamic client registration, for audit surfaces. */
  clientName: string;
  scopes: string[];
}

/**
 * The provider's storage form of an opaque token: base64url(SHA-256), no
 * padding (`storeTokens: "hashed"`, its default). Migration 0027 computes the
 * same digest for tokens copied from 1.6.
 */
export function hashOAuthToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/**
 * Resolves an OAuth 2.1 bearer token to its user.
 *
 * Applies the checks the provider's own introspection makes for an opaque
 * access token — a stored digest, not expired, not revoked, a client that
 * still exists and is enabled, and a session that is still alive when the
 * token is bound to one — plus the audience: a token minted for some other
 * resource is not a token for this API. Read straight from the provider's
 * tables, so a deleted row is refused on the very next request.
 */
export async function verifyOAuthToken(
  db: Db,
  config: Config,
  token: string,
): Promise<OAuthGrant | null> {
  if (!token) return null;
  const [row] = await db
    .select({ token: oauthAccessToken, account: user, client: oauthClient, session })
    .from(oauthAccessToken)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthAccessToken.clientId))
    .innerJoin(user, eq(user.id, oauthAccessToken.userId))
    .leftJoin(session, eq(session.id, oauthAccessToken.sessionId))
    .where(eq(oauthAccessToken.token, hashOAuthToken(token)))
    .limit(1);
  if (!row) return null;

  const now = new Date();
  const { token: grant, client } = row;
  if (!grant.expiresAt || grant.expiresAt <= now || grant.revoked) return null;
  if (client.disabled) return null;
  // A session-bound token dies with its session; the provider revokes it on
  // sign-out, and an expired session must not outlive that by a race.
  if (grant.sessionId && (!row.session || row.session.expiresAt <= now)) return null;
  const resources = grant.resources ?? [];
  if (resources.length > 0 && !resources.includes(mcpResource(config))) return null;

  return {
    clientId: client.clientId,
    clientName: client.name ?? client.clientId,
    scopes: grant.scopes,
    user: {
      id: row.account.id,
      email: row.account.email,
      name: row.account.name,
      image: row.account.image,
      emailVerified: row.account.emailVerified,
    },
  };
}

type ClientRow = typeof oauthClient.$inferSelect;

/**
 * Only the hostnames, never the full redirect URLs: the host is what tells a
 * user whether "Claude" really is claude.ai, and a full URL invites a
 * registration whose path is a sentence of its own.
 */
function redirectHosts(row: ClientRow): string[] {
  const hosts = new Set<string>();
  for (const url of row.redirectUris) {
    try {
      hosts.add(new URL(url.trim()).host);
    } catch {
      // A malformed registration says nothing useful — leave it out.
    }
  }
  return [...hosts];
}

function toClientDto(row: ClientRow): OauthClient {
  return {
    clientId: row.clientId,
    name: row.name ?? row.clientId,
    icon: row.icon,
    redirectHosts: redirectHosts(row),
  };
}

/** Consent-screen lookup. 404 for unknown or disabled clients. */
export async function getClient(db: Db, clientId: string): Promise<OauthClient> {
  const [row] = await db
    .select()
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);
  if (!row || row.disabled) throw errors.notFound();
  return toClientDto(row);
}

/** Connectors this user has authorized, newest first. */
export async function listConnections(db: Db, userId: string): Promise<OauthConnection[]> {
  const rows = await db
    .select({ client: oauthClient, consent: oauthConsent })
    .from(oauthConsent)
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(oauthConsent.userId, userId))
    .orderBy(desc(oauthConsent.createdAt));

  return rows.map((row) => ({
    ...toClientDto(row.client),
    grantedAt: (row.consent.createdAt ?? new Date()).toISOString(),
    scopes: row.consent.scopes,
  }));
}

/**
 * Disconnects a connector: the consent goes, and so does every token issued
 * under it. Dropping the tokens is the part that actually ends access —
 * without it the connector keeps working for up to an hour, and its refresh
 * token for a week.
 */
export async function revokeConnection(db: Db, userId: string, clientId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
      .returning({ id: oauthConsent.id });
    if (deleted.length === 0) throw errors.notFound();
    await tx
      .delete(oauthAccessToken)
      .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)));
    await tx
      .delete(oauthRefreshToken)
      .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)));
  });
}
