import { mcp } from '@better-auth/mcp';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { genericOAuth, twoFactor } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import type { Config, OidcConfig } from '../config.js';
import { OIDC_PROVIDER_ID } from '../config.js';
import type { Db } from '../db/client.js';
import {
  account,
  passkey as passkeyTable,
  session,
  twoFactor as twoFactorTable,
  user,
  verification,
} from '../db/schema/auth.js';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
} from '../db/schema/oauth.js';
import { userSettings } from '../db/schema/settings.js';
import { getInstanceSettings, isAdminAddress } from '../modules/admin/service.js';

/** Access tokens live an hour; a refresh token carries the grant for a week. */
const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 3600;
const OAUTH_REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Marks a client secret copied from Better Auth 1.6, which stored secrets in
 * the clear; migration 0027 could not encrypt them in SQL. See
 * `clientSecretStorage`.
 */
export const LEGACY_CLIENT_SECRET_PREFIX = 'legacy-plain:';

/** The canonical MCP resource (RFC 8707/9728): the URL clients actually call. */
export function mcpResource(config: Config): string {
  return `${config.APP_URL}/api/mcp`;
}

/**
 * `@better-auth/mcp` refuses a resource that is neither HTTPS nor loopback, and
 * no hosted assistant would connect to one anyway. An instance served over
 * plain HTTP on a LAN boots without the OAuth server; `okp_` tokens still
 * reach /api/mcp there.
 */
export function oauthServerEnabled(config: Config): boolean {
  const url = new URL(config.APP_URL);
  return (
    url.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.hostname.endsWith('.localhost')
  );
}

/**
 * Plugin endpoints OpenKeep does not serve. From the OAuth provider: client
 * and consent CRUD (the connected-apps screen has its own session-only
 * routes), resource administration, RP logout and the session-backed
 * pre-login lookups — fewer doors on an unauthenticated surface; the ones left
 * are what an MCP client and the consent screen need. From two-factor: the
 * email/SMS code routes.
 */
const DISABLED_PATHS = [
  '/oauth2/create-client',
  '/admin/oauth2/create-client',
  '/oauth2/get-client',
  '/oauth2/public-client',
  '/oauth2/public-client-prelogin',
  '/oauth2/get-clients',
  '/admin/oauth2/update-client',
  '/oauth2/update-client',
  '/oauth2/client/rotate-secret',
  '/oauth2/client/rotate-keys',
  '/oauth2/delete-client',
  '/oauth2/get-consent',
  '/oauth2/get-consents',
  '/oauth2/update-consent',
  '/oauth2/delete-consent',
  '/oauth2/continue',
  '/oauth2/end-session',
  '/oauth2/end-session/confirm',
  '/admin/oauth2/resources',
  '/admin/oauth2/resources/:identifier',
  '/admin/oauth2/resources/:identifier/clients/:client_id',
  // Two-step verification is TOTP only: no email or SMS codes to send.
  '/two-factor/send-otp',
  '/two-factor/verify-otp',
];

/** Second-factor failures, across sign-in attempts, before the account locks for 15 minutes. */
const TWO_FACTOR_MAX_FAILED_ATTEMPTS = 10;

/**
 * The generic OpenID Connect sign-in (Authentik, Keycloak, Pocket ID, …),
 * through Better Auth's `genericOAuth` plugin: discovery, PKCE, and ID tokens
 * checked against the provider's published keys. A provider that cannot be
 * reached at boot is retried on the first sign-in instead of failing the boot,
 * so password and Google/GitHub sign-in never depend on it being up.
 */
function oidcPlugin(oidc: OidcConfig) {
  return genericOAuth({
    config: [
      {
        providerId: OIDC_PROVIDER_ID,
        name: oidc.label,
        discoveryUrl: oidc.discoveryUrl,
        clientId: oidc.clientId,
        clientSecret: oidc.clientSecret,
        scopes: oidc.scopes,
        pkce: true,
        // The account is keyed by the ID token's `sub`; never take one whose
        // signature could not be checked.
        requireIdTokenVerification: true,
        // Signing out of OpenKeep ends the OpenKeep session only; the person's
        // session at their identity provider is theirs to end.
        disableProviderLogout: true,
      },
    ],
  });
}

/**
 * Better Auth: email/password + optional social, plus `@better-auth/mcp` — the
 * OAuth 2.1 authorization server that hosted AI clients (claude.ai, ChatGPT)
 * require to reach /api/mcp, since neither can present an `okp_` token.
 *
 * The plugin is the one exception to the core-only stance in docs/DECISIONS.md;
 * that entry records the trade and what we hardened around it.
 */
export function createAuth(config: Config, db: Db) {
  const mailer = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
  const secret = config.BETTER_AUTH_SECRET;
  const oidc = config.oidc;

  /**
   * Client secrets are encrypted at rest with the auth secret (the provider's
   * own default once access tokens are opaque — HS256 ID tokens need the
   * plaintext back). The one addition: a secret copied from 1.6 is still in
   * the clear behind a marker, and is read as such until the client is gone.
   */
  const clientSecretStorage = {
    encrypt: (clientSecret: string) => symmetricEncrypt({ key: secret, data: clientSecret }),
    decrypt: async (stored: string) =>
      stored.startsWith(LEGACY_CLIENT_SECRET_PREFIX)
        ? stored.slice(LEGACY_CLIENT_SECRET_PREFIX.length)
        : symmetricDecrypt({ key: secret, data: stored }),
  };

  const oauthPlugins = oauthServerEnabled(config)
    ? [
        mcp({
          // Where the authorize endpoint sends a visitor who is not signed in;
          // the provider resumes the signed request once the session exists.
          loginPage: '/login',
          consentPage: '/oauth/consent',
          resource: mcpResource(config),
          // Opaque, database-backed access tokens rather than JWTs: deleting
          // the row ends access on the next request (DECISIONS #38). Without
          // this the provider signs a JWT whenever the client names a
          // resource, which every MCP client does.
          disableJwtPlugin: true,
          storeClientSecret: clientSecretStorage,
          // Dynamic client registration stays open — the MCP discovery flow
          // needs it — so PKCE is the only thing binding a code to the client
          // that asked for it. The provider requires it of public clients
          // and of every `offline_access` request; this covers confidential
          // registrations too.
          allowDynamicClientRegistration: true,
          allowUnauthenticatedClientRegistration: true,
          clientRegistrationRequirePKCE: true,
          // Native MCP clients (Claude Code, Cursor) register loopback
          // callbacks without saying they are native apps.
          clientRegistrationDefaultApplicationType: 'infer',
          // One resource, and clients migrated from 1.6 carry no resource
          // links; every client may ask for it.
          enforcePerClientResources: false,
          accessTokenExpiresIn: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
          refreshTokenExpiresIn: OAUTH_REFRESH_TOKEN_TTL_SECONDS,
          // Budgets live in Fastify (src/plugins/auth.ts): 60/min for the
          // OAuth POSTs, one place to read and tune.
          rateLimit: {
            token: false,
            authorize: false,
            introspect: false,
            revoke: false,
            register: false,
            rotateClientKeys: false,
            userinfo: false,
          },
        }),
      ]
    : [];

  return betterAuth({
    baseURL: config.APP_URL,
    basePath: '/api/auth',
    secret: config.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(config.APP_URL).origin],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user,
        session,
        account,
        verification,
        twoFactor: twoFactorTable,
        passkey: passkeyTable,
        oauthClient,
        oauthResource,
        oauthClientResource,
        oauthRefreshToken,
        oauthAccessToken,
        oauthConsent,
        oauthClientAssertion,
      },
    }),
    disabledPaths: DISABLED_PATHS,
    plugins: [
      // First, so its after-sign-in hook turns a password sign-in into a
      // second-factor challenge before the OAuth provider's hook could resume
      // a connector's authorization on the strength of the password alone.
      twoFactor({
        issuer: 'OpenKeep',
        // Account-wide, across challenges and IPs: what the per-IP limit on
        // /api/auth cannot see. A six-digit code then takes years to guess.
        accountLockout: { maxFailedAttempts: TWO_FACTOR_MAX_FAILED_ATTEMPTS, durationSeconds: 900 },
      }),
      passkey({
        rpID: new URL(config.APP_URL).hostname,
        rpName: 'OpenKeep',
        origin: new URL(config.APP_URL).origin,
      }),
      ...oauthPlugins,
      ...(oidc ? [oidcPlugin(oidc)] : []),
    ],
    account: {
      // Google's tokens now carry Drive and Tasks access (the integrations),
      // so every provider token is encrypted at rest with the auth secret.
      // Rows written before this read as they are (Better Auth tells the two
      // apart) and are encrypted on their next write.
      encryptOAuthTokens: true,
      accountLinking: {
        // OpenKeep never verifies an email itself, so Better Auth's default
        // (link only into a locally verified account) would make the
        // `verified-email` policy a no-op. Choosing it means trusting the
        // provider's `email_verified` alone — for Google and GitHub too.
        requireLocalEmailVerified: oidc?.accountLinking !== 'verified-email',
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      // New accounts only through an identity provider; existing passwords
      // still sign in.
      disableSignUp: config.DISABLE_PASSWORD_SIGNUP,
      ...(mailer
        ? {
            sendResetPassword: async ({
              user: u,
              url,
            }: {
              user: { email: string };
              url: string;
            }) => {
              await mailer.sendMail({
                from: config.SMTP_FROM ?? 'openkeep@localhost',
                to: u.email,
                subject: 'Reset your OpenKeep password',
                text: `Click the link to reset your OpenKeep password:\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
              });
            },
          }
        : {}),
    },
    session: {
      cookieCache: { enabled: true, maxAge: 300 },
    },
    socialProviders: {
      ...(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: config.GOOGLE_CLIENT_ID,
              clientSecret: config.GOOGLE_CLIENT_SECRET,
            },
          }
        : {}),
      ...(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET
        ? {
            github: {
              clientId: config.GITHUB_CLIENT_ID,
              clientSecret: config.GITHUB_CLIENT_SECRET,
            },
          }
        : {}),
    },
    databaseHooks: {
      user: {
        create: {
          /**
           * The one place a new account is born, whichever door it came
           * through — the sign-up form or a first OAuth login — so closing
           * public sign-up belongs here and nowhere else. Better Auth's own
           * `disableSignUp` is decided at boot; this switch is flipped from the
           * admin panel at runtime, so the row is read per attempt.
           *
           * An address in ADMIN_EMAILS is let through only when the provider
           * signing it in vouches for it (`email_verified`): the owner can still
           * create their account through Google, GitHub or OIDC on an instance
           * they already closed, but typing an admin address into the form
           * proves nothing, so on a closed instance it is turned away like any
           * other — otherwise a stranger could take the address and the account.
           */
          before: async (u) => {
            if (u.emailVerified === true && isAdminAddress(config, u.email)) return;
            const { signupEnabled } = await getInstanceSettings(db);
            if (!signupEnabled) {
              throw new APIError('FORBIDDEN', {
                code: 'SIGNUP_DISABLED',
                message: 'Sign-ups are closed on this instance',
              });
            }
          },
          after: async (u) => {
            await db.insert(userSettings).values({ userId: u.id }).onConflictDoNothing();
          },
        },
      },
      account: {
        create: {
          /**
           * `OIDC_ACCOUNT_LINKING=off` means an identity-provider login never
           * attaches itself to an account that already exists — not even one
           * Google or GitHub verified, which Better Auth's own gate would let
           * through. A brand-new user has no accounts yet, so first logins
           * pass; the refusal reaches the login page as `account_not_linked`.
           */
          before: async (acct) => {
            if (acct.providerId !== OIDC_PROVIDER_ID || oidc?.accountLinking !== 'off') return;
            const [existing] = await db
              .select({ id: account.id })
              .from(account)
              .where(eq(account.userId, acct.userId))
              .limit(1);
            if (existing) {
              throw new APIError('FORBIDDEN', {
                code: 'account_not_linked',
                message: 'An account with this email already exists',
              });
            }
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image?: string | null | undefined;
  emailVerified: boolean;
}
