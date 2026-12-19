import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Auth, SessionUser } from '../auth/auth.js';
import { LEGACY_CLIENT_SECRET_PREFIX, oauthServerEnabled } from '../auth/auth.js';
import type { Config } from '../config.js';
import type { Db } from '../db/client.js';
import { oauthClient } from '../db/schema/oauth.js';
import { errors } from '../lib/errors.js';
import { enterProtectionContext, isRevealed } from '../lib/note-protection.js';
import { verifyApiToken } from '../modules/api-tokens/service.js';
import { verifyOAuthToken } from '../modules/oauth/service.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser;
    sessionId: string;
    /** Set when the request authenticated with a PAT (Bearer okp_…). */
    tokenId?: string;
    /** Set when the request authenticated with an OAuth 2.1 access token. */
    oauthClientId?: string;
  }
  interface FastifyInstance {
    requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    realtime: import('../realtime/registry.js').Realtime;
    /** Undefined unless METRICS_ENABLED — the jobs runner shares this one. */
    metrics: import('../lib/metrics.js').Metrics | undefined;
    /** Undefined unless an AI model is configured — the jobs runner shares this one. */
    ai: import('../modules/ai/service.js').AiService | undefined;
  }
}

/**
 * preHandler for session-only surfaces (e.g. token management).
 *
 * Non-browser credentials are turned away as a class: an OAuth access token is
 * held by a third-party AI client, so it has even less business minting PATs or
 * reaching the admin panel than a PAT does.
 */
export async function rejectPatAuth(req: FastifyRequest): Promise<void> {
  if (req.tokenId !== undefined || req.oauthClientId !== undefined) {
    throw errors.forbidden('API tokens cannot access this endpoint — sign in with a browser');
  }
}

export function toWebHeaders(req: FastifyRequest): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.append(key, value);
    }
  }
  return headers;
}

/**
 * Better Auth 1.6 served the MCP authorization server under `/mcp/*`. Clients
 * connected before the upgrade cached those URLs from the old discovery
 * document and keep refreshing against them, so they are aliased to the 1.7
 * provider's endpoints rather than left to 404.
 */
const LEGACY_OAUTH_PATHS: Record<string, string> = {
  '/api/auth/mcp/authorize': '/api/auth/oauth2/authorize',
  '/api/auth/mcp/token': '/api/auth/oauth2/token',
  '/api/auth/mcp/register': '/api/auth/oauth2/register',
};

/** Adds `consent` to an OAuth `prompt` value unless it is already there. */
function withConsentPrompt(prompt: string | null): string {
  const values = (prompt ?? '').split(' ').filter(Boolean);
  return values.includes('consent') ? values.join(' ') : [...values, 'consent'].join(' ');
}

/**
 * A confidential client copied from 1.6 (migration 0027) is registered for
 * `client_secret_basic`, the 1.6 default, because 1.6 never recorded which
 * form a client chose — and the 1.7 token endpoint refuses the other one. For
 * those clients only, a secret sent in the form body is moved into the Basic
 * header the registration says to expect.
 */
async function legacyClientCredentialsToBasic(
  db: Db,
  headers: Headers,
  form: URLSearchParams,
): Promise<boolean> {
  const clientId = form.get('client_id');
  const clientSecret = form.get('client_secret');
  if (!clientId || !clientSecret || headers.has('authorization')) return false;
  const [client] = await db
    .select({ secret: oauthClient.clientSecret, method: oauthClient.tokenEndpointAuthMethod })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
    .limit(1);
  if (!client?.secret?.startsWith(LEGACY_CLIENT_SECRET_PREFIX)) return false;
  if (client.method !== 'client_secret_basic') return false;
  form.delete('client_secret');
  const basic = Buffer.from(
    `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`,
  ).toString('base64');
  headers.set('authorization', `Basic ${basic}`);
  return true;
}

/**
 * Bridges Better Auth's fetch handler into Fastify at /api/auth/* and
 * decorates `requireAuth` + `req.user`. Also mounts the OAuth discovery
 * documents at the origin root, where MCP clients look for them.
 */
export async function registerAuth(
  app: FastifyInstance,
  config: Config,
  auth: Auth,
  db: Db,
): Promise<void> {
  const handler = async (req: FastifyRequest, reply: FastifyReply) => {
    const url = new URL(req.raw.url ?? '/', config.APP_URL);
    const method = req.method.toUpperCase();
    const headers = toWebHeaders(req);

    const alias = LEGACY_OAUTH_PATHS[url.pathname];
    if (alias) url.pathname = alias;

    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD' && req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') {
        // Form-encoded token/registration requests pass through untouched.
        body = req.body;
      } else {
        body = JSON.stringify(req.body);
        headers.set('content-type', 'application/json');
      }
    }
    const isForm = typeof req.body === 'string' && body !== undefined;

    // Dynamic client registration is open by design — the discovery flow needs
    // it — which means any stranger can mint a client and craft an authorize
    // link. Without a consent step, a signed-in victim following that link
    // would hand over a code silently (the provider skips consent it has seen
    // before). Forcing `prompt=consent` makes every grant an explicit,
    // per-client act instead of a drive-by — in the query of a GET and in the
    // form of a POST, the two ways the endpoint accepts a request.
    if (url.pathname === '/api/auth/oauth2/authorize') {
      url.searchParams.set('prompt', withConsentPrompt(url.searchParams.get('prompt')));
      if (isForm) {
        const form = new URLSearchParams(body);
        form.set('prompt', withConsentPrompt(form.get('prompt')));
        body = form.toString();
      }
    }

    if (url.pathname === '/api/auth/oauth2/token' && isForm) {
      const form = new URLSearchParams(body);
      if (await legacyClientCredentialsToBasic(db, headers, form)) body = form.toString();
    }

    const response = await auth.handler(
      new Request(url, { method, headers, ...(body !== undefined ? { body } : {}) }),
    );

    reply.status(response.status);
    response.headers.forEach((value, key) => {
      if (key === 'set-cookie') return;
      reply.header(key, value);
    });
    const setCookies = response.headers.getSetCookie();
    if (setCookies.length > 0) reply.header('set-cookie', setCookies);
    reply.send(response.body ? Buffer.from(await response.arrayBuffer()) : null);
  };

  await app.register(async (scope) => {
    // RFC 6749 token and registration requests are form-encoded; without a
    // parser Fastify would answer 415 before Better Auth ever sees them. Kept
    // as a raw string and forwarded verbatim, scoped to these routes only.
    scope.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_req, payload, done) => {
        done(null, payload);
      },
    );

    scope.route({ method: 'GET', url: '/api/auth/*', handler });
    scope.route({
      method: 'POST',
      url: '/api/auth/*',
      // Credential endpoints: 10/min/IP.
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      handler,
    });

    /**
     * The OAuth machinery gets its own, looser budget. The 10/min above exists
     * to slow password guessing, and none of these take a password: connecting
     * one client already costs three POSTs (register, consent, token), every
     * connector refreshes hourly, and a shared egress IP multiplies both — so
     * the credential limit would turn into connectors that mysteriously stop
     * working. Still bounded, because registration is unauthenticated. The
     * provider's own per-endpoint limits are switched off (src/auth/auth.ts)
     * so this is the one budget.
     */
    const oauthLimit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, handler };
    scope.route({ method: 'POST', url: '/api/auth/oauth2/*', ...oauthLimit });
    scope.route({ method: 'POST', url: '/api/auth/mcp/*', ...oauthLimit });
  });

  /**
   * The provider's issuer is `${APP_URL}/api/auth`, and it serves its metadata
   * under that path. Clients probe the RFC 8414 path-suffixed form, the bare
   * origin root (what 1.6 advertised), and the RFC 9728 protected-resource
   * documents, so each is re-served here from the provider rather than
   * redirected — a redirect is one more thing for a client to get wrong.
   */
  const forwardMetadata = (target: string) => async (req: FastifyRequest, reply: FastifyReply) => {
    const response = await auth.handler(
      new Request(new URL(target, config.APP_URL), { headers: toWebHeaders(req) }),
    );
    reply.status(response.status);
    const type = response.headers.get('content-type');
    if (type) reply.header('content-type', type);
    if (response.ok) reply.header('cache-control', 'public, max-age=3600');
    return reply.send(Buffer.from(await response.arrayBuffer()));
  };

  if (oauthServerEnabled(config)) {
    const asMetadata = forwardMetadata('/api/auth/.well-known/oauth-authorization-server');
    const oidcMetadata = forwardMetadata('/api/auth/.well-known/openid-configuration');
    const prm = forwardMetadata('/.well-known/oauth-protected-resource/api/mcp');
    const routes: [string, typeof prm][] = [
      ['/.well-known/oauth-authorization-server', asMetadata],
      ['/.well-known/oauth-authorization-server/api/auth', asMetadata],
      ['/.well-known/openid-configuration', oidcMetadata],
      ['/.well-known/openid-configuration/api/auth', oidcMetadata],
      ['/.well-known/oauth-protected-resource', prm],
      ['/.well-known/oauth-protected-resource/api/mcp', prm],
    ];
    for (const [url, handler] of routes)
      app.route({ method: 'GET', url, schema: { hide: true }, handler });
  }

  app.decorate('requireAuth', async (req: FastifyRequest, _reply: FastifyReply) => {
    // Opened before the session is known so that an early throw still leaves a
    // context behind — an absent one and a `revealed: false` one mean the same
    // thing, but only one of them is an accident waiting to happen.
    const protection = enterProtectionContext();

    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      const secret = header.slice('Bearer '.length);
      // Neither branch below carries a reveal: a token, unlike a browser,
      // cannot be asked to retype a password — so protected notes stay hidden
      // from the MCP server and every other agent holding a credential.
      if (secret.startsWith('okp_')) {
        const verified = await verifyApiToken(db, secret);
        if (!verified) throw errors.unauthorized('Invalid or expired API token');
        req.user = verified.user;
        req.tokenId = verified.tokenId;
        req.sessionId = `pat:${verified.tokenId}`;
        return;
      }
      const granted = await verifyOAuthToken(db, config, secret);
      if (!granted) throw errors.unauthorized('Invalid or expired access token');
      req.user = granted.user;
      req.oauthClientId = granted.clientId;
      req.sessionId = `oauth:${granted.clientId}`;
      return;
    }
    const session = await auth.api.getSession({ headers: toWebHeaders(req) });
    if (!session) throw errors.unauthorized();
    req.user = session.user as SessionUser;
    req.sessionId = session.session.id;
    protection.revealed = isRevealed(req.sessionId);
  });
}
