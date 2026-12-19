import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { session, user } from './auth.js';

/**
 * OAuth 2.1 authorization server tables for `@better-auth/mcp`, which runs on
 * `@better-auth/oauth-provider` (Better Auth 1.7). Shapes follow that plugin's
 * field declarations — property names are the contract, since the Drizzle
 * adapter looks fields up by name; column names come from drizzle-kit's
 * snake_case casing like every other table.
 *
 * Access and refresh tokens are opaque and stored as SHA-256 digests, never in
 * the clear, so a revoked grant stops working on the next request — the same
 * immediate-revocation property the `okp_` tokens have.
 *
 * Two of the provider's models share a name with a 1.6 table that is kept
 * (see the legacy block below), so their tables carry a `_v2` suffix; the
 * adapter maps them by property name, not table name.
 */

export const oauthClient = pgTable(
  'oauth_client',
  {
    id: text().primaryKey(),
    clientId: text().notNull().unique(),
    clientSecret: text(),
    clientDiscoveryId: text(),
    disabled: boolean().default(false),
    skipConsent: boolean(),
    enableEndSession: boolean(),
    subjectType: text(),
    scopes: text().array(),
    clientCredentialsScopes: text().array().default([]),
    userId: text().references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow(),
    name: text(),
    uri: text(),
    icon: text(),
    contacts: text().array(),
    tos: text(),
    policy: text(),
    softwareId: text(),
    softwareVersion: text(),
    softwareStatement: text(),
    redirectUris: text().array().notNull(),
    postLogoutRedirectUris: text().array(),
    backchannelLogoutUri: text(),
    backchannelLogoutSessionRequired: boolean(),
    tokenEndpointAuthMethod: text(),
    applicationType: text(),
    jwks: text(),
    jwksUri: text(),
    grantTypes: text().array(),
    responseTypes: text().array(),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean().default(false),
    referenceId: text(),
    metadata: jsonb(),
  },
  (t) => [index('oauth_client_user_id_idx').on(t.userId)],
);

/** Protected resources (RFC 8707); OpenKeep has exactly one, `/api/mcp`, seeded at boot. */
export const oauthResource = pgTable('oauth_resource', {
  id: text().primaryKey(),
  identifier: text().notNull().unique(),
  name: text().notNull(),
  accessTokenTtl: integer(),
  refreshTokenTtl: integer(),
  signingAlgorithm: text(),
  signingKeyId: text(),
  allowedScopes: text().array(),
  customClaims: jsonb(),
  dpopBoundAccessTokensRequired: boolean().default(false),
  disabled: boolean().default(false),
  createdAt: timestamp({ withTimezone: true }).defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).defaultNow(),
  policyVersion: integer().default(1),
  metadata: jsonb(),
});

export const oauthClientResource = pgTable(
  'oauth_client_resource',
  {
    id: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    resourceId: text()
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: 'cascade' }),
    metadata: jsonb(),
    createdAt: timestamp({ withTimezone: true }).defaultNow(),
  },
  (t) => [
    uniqueIndex('oauth_client_resource_client_resource_uidx').on(t.clientId, t.resourceId),
    index('oauth_client_resource_resource_id_idx').on(t.resourceId),
  ],
);

export const oauthRefreshToken = pgTable(
  'oauth_refresh_token',
  {
    id: text().primaryKey(),
    /** SHA-256 digest (base64url) of the token the client holds. */
    token: text().notNull().unique(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text().references(() => session.id, { onDelete: 'set null' }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text(),
    authorizationCodeId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow(),
    revoked: timestamp({ withTimezone: true }),
    rotatedAt: timestamp({ withTimezone: true }),
    rotationReplayResponse: text(),
    rotationReplayExpiresAt: timestamp({ withTimezone: true }),
    authTime: timestamp({ withTimezone: true }),
    confirmation: jsonb(),
    scopes: text().array().notNull(),
  },
  (t) => [
    index('oauth_refresh_token_client_id_idx').on(t.clientId),
    index('oauth_refresh_token_session_id_idx').on(t.sessionId),
    index('oauth_refresh_token_user_id_idx').on(t.userId),
    index('oauth_refresh_token_authorization_code_id_idx').on(t.authorizationCodeId),
  ],
);

export const oauthAccessToken = pgTable(
  'oauth_access_token_v2',
  {
    id: text().primaryKey(),
    /** SHA-256 digest (base64url) of the opaque token the client holds. */
    token: text().unique(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: text().references(() => session.id, { onDelete: 'set null' }),
    userId: text().references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text(),
    authorizationCodeId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    refreshId: text().references(() => oauthRefreshToken.id, { onDelete: 'cascade' }),
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).defaultNow(),
    revoked: timestamp({ withTimezone: true }),
    confirmation: jsonb(),
    scopes: text().array().notNull(),
  },
  (t) => [
    index('oauth_access_token_v2_client_id_idx').on(t.clientId),
    index('oauth_access_token_v2_session_id_idx').on(t.sessionId),
    index('oauth_access_token_v2_user_id_idx').on(t.userId),
    index('oauth_access_token_v2_authorization_code_id_idx').on(t.authorizationCodeId),
    index('oauth_access_token_v2_refresh_id_idx').on(t.refreshId),
  ],
);

/** A row is a grant: the 1.7 provider stores no "denied" consents. */
export const oauthConsent = pgTable(
  'oauth_consent_v2',
  {
    id: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    userId: text().references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    scopes: text().array().notNull(),
    createdAt: timestamp({ withTimezone: true }).defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).defaultNow(),
  },
  (t) => [
    index('oauth_consent_v2_client_id_idx').on(t.clientId),
    index('oauth_consent_v2_user_id_idx').on(t.userId),
  ],
);

/** Single-use `private_key_jwt` assertion ids; unused by the public MCP clients but part of the model. */
export const oauthClientAssertion = pgTable('oauth_client_assertion', {
  id: text().primaryKey(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

/*
 * Better Auth 1.6 `mcp` plugin tables, superseded by the ones above. Kept (not
 * dropped) so the copy into the new tables can be checked, and so rolling a
 * deploy back to 1.6 finds its own data where it left it. Nothing reads or
 * writes them any more. Migration 0027 copied clients, consents and live
 * tokens across.
 */

export const legacyOauthApplication = pgTable(
  'oauth_application',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    icon: text(),
    metadata: text(),
    clientId: text().notNull().unique(),
    clientSecret: text(),
    redirectUrls: text().notNull(),
    type: text().notNull(),
    disabled: boolean().notNull().default(false),
    userId: text().references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index('oauth_application_user_id_idx').on(t.userId)],
);

export const legacyOauthAccessToken = pgTable(
  'oauth_access_token',
  {
    id: text().primaryKey(),
    accessToken: text().notNull().unique(),
    refreshToken: text().notNull().unique(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }).notNull(),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }).notNull(),
    clientId: text()
      .notNull()
      .references(() => legacyOauthApplication.clientId, { onDelete: 'cascade' }),
    userId: text().references(() => user.id, { onDelete: 'cascade' }),
    scopes: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('oauth_access_token_client_id_idx').on(t.clientId),
    index('oauth_access_token_user_id_idx').on(t.userId),
  ],
);

export const legacyOauthConsent = pgTable(
  'oauth_consent',
  {
    id: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => legacyOauthApplication.clientId, { onDelete: 'cascade' }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    scopes: text().notNull(),
    consentGiven: boolean().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index('oauth_consent_client_id_idx').on(t.clientId),
    index('oauth_consent_user_id_idx').on(t.userId),
  ],
);
