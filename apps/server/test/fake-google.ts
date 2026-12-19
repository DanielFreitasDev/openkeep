import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A fake Google on a loopback port: the parts of OAuth 2.0 (consent, code
 * exchange with PKCE, refresh, revocation), Drive's multipart upload and the
 * Tasks API that OpenKeep's integrations call, with Google's request and
 * error shapes. The server reaches it through GOOGLE_TEST_ORIGIN; a browser
 * reaches its consent endpoint when the e2e suite reroutes accounts.google.com.
 *
 * It is strict where a mistake would hide a bug — PKCE, the redirect URI, the
 * client secret, bearer tokens, scopes — and lets a test break any call once
 * (`failNext`) or pull the grant (`revoke`) to exercise the failure paths.
 */

export const FAKE_CLIENT_ID = 'fake-google-client.apps.googleusercontent.com';
export const FAKE_CLIENT_SECRET = 'fake-google-client-secret';

export interface FakeAccount {
  sub: string;
  email: string;
  name: string;
}

export interface FakeDoc {
  id: string;
  sub: string;
  name: string;
  mimeType: string;
  html: string;
}

export interface FakeTask {
  id: string;
  sub: string;
  list: string;
  title: string;
  notes?: string;
  due?: string;
  status: string;
}

interface Grant {
  sub: string;
  scopes: Set<string>;
  refreshToken: string | null;
  revoked: boolean;
}

interface AccessToken {
  sub: string;
  scopes: Set<string>;
  expiresAt: number;
  grant: Grant;
}

interface PendingCode {
  sub: string;
  scopes: Set<string>;
  redirectUri: string;
  challenge: string | null;
  offline: boolean;
}

export interface FakeGoogle {
  origin: string;
  accounts: Map<string, FakeAccount>;
  /** Who presses "Allow" on the next consent screen (an email), or "deny" to cancel. */
  next: string | 'deny';
  /** Scopes the person un-ticks on the next consent screen (granular consent). */
  untick: string[];
  docs: FakeDoc[];
  tasks: Map<string, FakeTask>;
  /** Every API call that reached the fake, as `METHOD /path`. */
  calls: string[];
  /** Answer the next request whose `METHOD /path` matches with this error, once. */
  failNext: (match: RegExp, status: number, body: unknown) => void;
  /** Ages every access token out, so the next call must refresh. */
  expireAccessTokens: () => void;
  /** What revoking the app at myaccount.google.com does. */
  revoke: (email: string) => void;
  /** Scopes the account has granted and not revoked. */
  grantedScopes: (email: string) => string[];
  /** Refresh tokens ever issued that Google would still honour. */
  liveRefreshTokens: () => number;
  close: () => Promise<void>;
}

const b64url = (s: string) => Buffer.from(s).toString('base64url');

/** An ID token shaped like Google's. Unsigned: the code flow reads it from Google's own TLS response. */
function idToken(account: FakeAccount, audience: string, issuer: string): string {
  const now = Math.floor(Date.now() / 1000);
  return [
    b64url(JSON.stringify({ alg: 'RS256', kid: 'fake', typ: 'JWT' })),
    b64url(
      JSON.stringify({
        iss: issuer,
        aud: audience,
        sub: account.sub,
        email: account.email,
        email_verified: true,
        name: account.name,
        iat: now,
        exp: now + 3600,
      }),
    ),
    b64url('signature'),
  ].join('.');
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function send(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

/** Google's API error envelope. */
function apiError(status: number, reason: string, message = reason) {
  return { error: { code: status, message, errors: [{ reason, message }], status: reason } };
}

export async function startFakeGoogle(opts: { port?: number } = {}): Promise<FakeGoogle> {
  const server: Server = createServer();
  await new Promise<void>((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;

  const accounts = new Map<string, FakeAccount>();
  const grants = new Map<string, Grant>(); // by sub
  const accessTokens = new Map<string, AccessToken>();
  const refreshTokens = new Map<string, Grant>();
  const codes = new Map<string, PendingCode>();
  const failures: { match: RegExp; status: number; body: unknown }[] = [];
  const docs: FakeDoc[] = [];
  const tasks = new Map<string, FakeTask>();
  const calls: string[] = [];
  const state: { next: string | 'deny'; untick: string[] } = { next: 'deny', untick: [] };

  const grantOf = (sub: string): Grant => {
    let g = grants.get(sub);
    if (!g || g.revoked) {
      g = { sub, scopes: new Set(), refreshToken: null, revoked: false };
      grants.set(sub, g);
    }
    return g;
  };

  const issueAccessToken = (grant: Grant) => {
    const token = `ya29.fake-${randomUUID()}`;
    accessTokens.set(token, {
      sub: grant.sub,
      scopes: new Set(grant.scopes),
      expiresAt: Date.now() + 3600_000,
      grant,
    });
    return token;
  };

  /** Bearer check plus scope check, answered the way Google answers. */
  const authorize = (req: IncomingMessage, res: ServerResponse, scope: string) => {
    const header = req.headers.authorization ?? '';
    const token = accessTokens.get(header.replace(/^Bearer /, ''));
    if (!token || token.grant.revoked || token.expiresAt <= Date.now()) {
      send(res, 401, apiError(401, 'authError', 'Invalid Credentials'));
      return null;
    }
    if (!token.scopes.has(scope)) {
      send(res, 403, apiError(403, 'insufficientPermissions', 'Insufficient Permission'));
      return null;
    }
    return token;
  };

  server.on('request', (req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', origin);
      const key = `${req.method} ${url.pathname}`;
      calls.push(key);
      const failure = failures.findIndex((f) => f.match.test(key));
      if (failure !== -1) {
        const [f] = failures.splice(failure, 1);
        send(res, f!.status, f!.body);
        return;
      }

      // ------------------------------------------------------------ consent
      if (req.method === 'GET' && url.pathname === '/o/oauth2/v2/auth') {
        const p = url.searchParams;
        const redirectUri = p.get('redirect_uri') ?? '';
        const back = new URL(redirectUri);
        back.searchParams.set('state', p.get('state') ?? '');
        if (p.get('client_id') !== FAKE_CLIENT_ID) {
          send(res, 400, { error: 'invalid_client' });
          return;
        }
        const account = state.next === 'deny' ? undefined : accounts.get(state.next);
        if (!account) {
          back.searchParams.set('error', 'access_denied');
          res.writeHead(302, { location: back.toString() }).end();
          return;
        }
        const asked = (p.get('scope') ?? '').split(' ').filter(Boolean);
        const scopes = new Set(asked.filter((s) => !state.untick.includes(s)));
        state.untick = [];
        if (p.get('include_granted_scopes') === 'true') {
          const prior = grants.get(account.sub);
          if (prior && !prior.revoked) for (const s of prior.scopes) scopes.add(s);
        }
        const code = `fake-code-${randomUUID()}`;
        codes.set(code, {
          sub: account.sub,
          scopes,
          redirectUri,
          challenge: p.get('code_challenge'),
          offline: p.get('access_type') === 'offline',
        });
        back.searchParams.set('code', code);
        back.searchParams.set('scope', [...scopes].join(' '));
        res.writeHead(302, { location: back.toString() }).end();
        return;
      }

      // ------------------------------------------------------------ token
      if (req.method === 'POST' && url.pathname === '/token') {
        const form = new URLSearchParams((await readBody(req)).toString());
        const basic = req.headers.authorization?.startsWith('Basic ')
          ? Buffer.from(req.headers.authorization.slice(6), 'base64').toString().split(':')
          : null;
        const clientId = basic ? decodeURIComponent(basic[0] ?? '') : form.get('client_id');
        const secret = basic ? decodeURIComponent(basic[1] ?? '') : form.get('client_secret');
        if (clientId !== FAKE_CLIENT_ID || secret !== FAKE_CLIENT_SECRET) {
          send(res, 401, { error: 'invalid_client' });
          return;
        }
        if (form.get('grant_type') === 'authorization_code') {
          const pending = codes.get(form.get('code') ?? '');
          codes.delete(form.get('code') ?? '');
          const verifier = form.get('code_verifier') ?? '';
          const challenge = createHash('sha256').update(verifier).digest('base64url');
          if (
            !pending ||
            pending.redirectUri !== form.get('redirect_uri') ||
            (pending.challenge !== null && pending.challenge !== challenge)
          ) {
            send(res, 400, { error: 'invalid_grant' });
            return;
          }
          const account = [...accounts.values()].find((a) => a.sub === pending.sub)!;
          const grant = grantOf(pending.sub);
          for (const s of pending.scopes) grant.scopes.add(s);
          let refreshToken: string | undefined;
          if (pending.offline) {
            refreshToken = `1//fake-${randomUUID()}`;
            grant.refreshToken = refreshToken;
            refreshTokens.set(refreshToken, grant);
          }
          send(res, 200, {
            access_token: issueAccessToken(grant),
            expires_in: 3599,
            token_type: 'Bearer',
            scope: [...grant.scopes].join(' '),
            id_token: idToken(account, FAKE_CLIENT_ID, 'https://accounts.google.com'),
            ...(refreshToken ? { refresh_token: refreshToken } : {}),
          });
          return;
        }
        if (form.get('grant_type') === 'refresh_token') {
          const grant = refreshTokens.get(form.get('refresh_token') ?? '');
          if (!grant || grant.revoked) {
            send(res, 400, {
              error: 'invalid_grant',
              error_description: 'Token has been expired or revoked.',
            });
            return;
          }
          send(res, 200, {
            access_token: issueAccessToken(grant),
            expires_in: 3599,
            token_type: 'Bearer',
            scope: [...grant.scopes].join(' '),
          });
          return;
        }
        send(res, 400, { error: 'unsupported_grant_type' });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/revoke') {
        const form = new URLSearchParams((await readBody(req)).toString());
        const token = form.get('token') ?? url.searchParams.get('token') ?? '';
        const grant = refreshTokens.get(token) ?? accessTokens.get(token)?.grant;
        if (!grant || grant.revoked) {
          send(res, 400, { error: 'invalid_token' });
          return;
        }
        grant.revoked = true;
        send(res, 200, {});
        return;
      }

      // ------------------------------------------------------------ Drive
      if (req.method === 'POST' && url.pathname === '/upload/drive/v3/files') {
        const token = authorize(req, res, 'https://www.googleapis.com/auth/drive.file');
        if (!token) return;
        const boundary = /boundary=([^;]+)/.exec(req.headers['content-type'] ?? '')?.[1];
        if (url.searchParams.get('uploadType') !== 'multipart' || !boundary) {
          send(res, 400, apiError(400, 'badRequest'));
          return;
        }
        const parts = (await readBody(req))
          .toString('utf8')
          .split(`--${boundary}`)
          .slice(1, -1)
          .map((part) => part.slice(part.indexOf('\r\n\r\n') + 4, part.lastIndexOf('\r\n')));
        const meta = JSON.parse(parts[0] ?? '{}') as { name?: string; mimeType?: string };
        const doc: FakeDoc = {
          id: `fakeDoc${randomUUID().replaceAll('-', '')}`,
          sub: token.sub,
          name: meta.name ?? 'Untitled',
          mimeType: meta.mimeType ?? '',
          html: parts[1] ?? '',
        };
        docs.push(doc);
        send(res, 200, { id: doc.id });
        return;
      }

      // ------------------------------------------------------------ Tasks
      const taskPath = /^\/tasks\/v1\/lists\/([^/]+)\/tasks(?:\/([^/]+))?$/.exec(url.pathname);
      if (taskPath) {
        const token = authorize(req, res, 'https://www.googleapis.com/auth/tasks');
        if (!token) return;
        const list = decodeURIComponent(taskPath[1] ?? '');
        const id = taskPath[2] ? decodeURIComponent(taskPath[2]) : null;
        if (req.method === 'POST' && id === null) {
          const body = JSON.parse((await readBody(req)).toString() || '{}') as Partial<FakeTask>;
          const task: FakeTask = {
            id: `fakeTask${randomUUID().replaceAll('-', '')}`,
            sub: token.sub,
            list,
            title: body.title ?? '',
            notes: body.notes,
            due: body.due,
            status: body.status ?? 'needsAction',
          };
          tasks.set(task.id, task);
          send(res, 200, task);
          return;
        }
        const task = id ? tasks.get(id) : undefined;
        if (!task || task.sub !== token.sub || task.list !== list) {
          send(res, 404, apiError(404, 'notFound', 'Task not found.'));
          return;
        }
        if (req.method === 'PATCH') {
          const body = JSON.parse((await readBody(req)).toString() || '{}') as Partial<FakeTask>;
          Object.assign(task, body, { id: task.id, sub: task.sub, list: task.list });
          send(res, 200, task);
          return;
        }
        if (req.method === 'DELETE') {
          tasks.delete(task.id);
          send(res, 204);
          return;
        }
      }

      send(res, 404, apiError(404, 'notFound'));
    })().catch((err: unknown) => {
      send(res, 500, { error: String(err) });
    });
  });

  return {
    origin,
    accounts,
    get next() {
      return state.next;
    },
    set next(v) {
      state.next = v;
    },
    get untick() {
      return state.untick;
    },
    set untick(v) {
      state.untick = v;
    },
    docs,
    tasks,
    calls,
    failNext: (match, status, body) => failures.push({ match, status, body }),
    expireAccessTokens: () => {
      for (const t of accessTokens.values()) t.expiresAt = 0;
    },
    revoke: (email) => {
      const account = accounts.get(email);
      const grant = account ? grants.get(account.sub) : undefined;
      if (grant) grant.revoked = true;
    },
    grantedScopes: (email) => {
      const account = accounts.get(email);
      const grant = account ? grants.get(account.sub) : undefined;
      return grant && !grant.revoked ? [...grant.scopes] : [];
    },
    liveRefreshTokens: () => [...refreshTokens.values()].filter((g) => !g.revoked).length,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
