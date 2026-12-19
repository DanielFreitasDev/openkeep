import type { FastifyBaseLogger } from 'fastify';
import { pino } from 'pino';
import type { Config } from '../config.js';

/**
 * Query parameters that carry a credential or a one-time secret on the
 * sign-in routes: an OAuth/OIDC callback brings back `code` and `state`, an
 * implicit flow or a provider's error can carry tokens and free text.
 */
const AUTH_SECRET_PARAMS = new Set([
  'code',
  'state',
  'id_token',
  'access_token',
  'refresh_token',
  'token',
  'error_description',
]);

/**
 * A request URL fit for the log: on `/api/auth/*` (Better Auth: the OAuth and
 * OIDC callbacks, the MCP authorization server) the values of the secret
 * parameters are replaced, so an authorization code never lands in a log file
 * that outlives it. Other URLs are left as they are.
 */
export function redactAuthUrl(url: string | undefined): string | undefined {
  if (!url?.startsWith('/api/auth/')) return url;
  const q = url.indexOf('?');
  if (q < 0) return url;
  const query = url
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const raw = eq < 0 ? pair : pair.slice(0, eq);
      let key = raw;
      try {
        key = decodeURIComponent(raw.replace(/\+/g, ' '));
      } catch {
        // a malformed key is logged as it came
      }
      return AUTH_SECRET_PARAMS.has(key) ? `${raw}=[redacted]` : pair;
    })
    .join('&');
  return `${url.slice(0, q)}?${query}`;
}

/** Fastify's own request serializer, with the URL passed through `redactAuthUrl`. */
export function serializeRequest(req: {
  method?: string;
  url?: string;
  headers?: Record<string, unknown>;
  host?: string;
  ip?: string;
  socket?: { remotePort?: number };
}) {
  return {
    method: req.method,
    url: redactAuthUrl(req.url),
    version: req.headers?.['accept-version'],
    host: req.host,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}

// Returned as FastifyBaseLogger so the FastifyInstance generic stays the
// default and plugins/handlers keep uniform instance types.
export function buildLogger(config: Config): FastifyBaseLogger {
  return pino({
    level: config.isTest ? 'silent' : config.LOG_LEVEL,
    // Note content must never appear above debug level.
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[redacted]',
    },
    // Fastify keeps its own serializers for `res` and `err` and takes this `req`.
    serializers: { req: serializeRequest },
    ...(config.isDev
      ? {
          transport: {
            target: 'pino-pretty',
            options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
          },
        }
      : {}),
  });
}
