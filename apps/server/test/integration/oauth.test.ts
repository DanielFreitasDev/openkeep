import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const RPC_ACCEPT = 'application/json, text/event-stream';
const REDIRECT_URI = 'https://claude.ai/api/mcp/auth_callback';
const RESOURCE = 'http://localhost:5173/api/mcp';
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

interface Tokens {
  access_token: string;
  refresh_token?: string;
  scope: string;
}

describe('oauth 2.1 authorization server', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('oauth-user@example.com', 'OAuth User');
  });
  afterAll(async () => {
    await t.close();
  });

  /** Dynamic client registration — unauthenticated, as the MCP flow requires. */
  const register = async (
    name = 'Test Connector',
    extra: Record<string, unknown> = {},
    url = '/api/auth/oauth2/register',
  ) => {
    const res = await t.app.inject({
      method: 'POST',
      url,
      payload: {
        redirect_uris: [REDIRECT_URI],
        client_name: name,
        token_endpoint_auth_method: 'none',
        ...extra,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { client_id: string; client_secret?: string };
  };

  /** GET /oauth2/authorize; returns the consent page URL it redirects to. */
  const startAuthorize = async (clientId: string, query: Record<string, string> = {}) => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/auth/oauth2/authorize',
      headers: { cookie },
      query: {
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        scope: 'openid offline_access',
        resource: RESOURCE,
        state: 'st',
        ...query,
      },
    });
    expect(res.statusCode, res.body).toBe(302);
    return new URL(res.headers.location as string, 'http://localhost:5173');
  };

  /** What the consent screen posts: the decision plus its own signed query. */
  const consent = (consentUrl: URL, accept: boolean) =>
    t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/consent',
      headers: { cookie, origin: 'http://localhost:5173' },
      payload: { accept, oauth_query: consentUrl.search.slice(1) },
    });

  const exchange = (form: Record<string, string>, headers: Record<string, string> = {}) =>
    t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/token',
      headers: { ...FORM, ...headers },
      payload: new URLSearchParams(form).toString(),
    });

  /** Runs authorize → consent → token and returns the token response. */
  const authorize = async (clientId: string): Promise<Tokens> => {
    const consentUrl = await startAuthorize(clientId);
    expect(consentUrl.pathname).toBe('/oauth/consent');
    const consented = await consent(consentUrl, true);
    expect(consented.statusCode, consented.body).toBe(200);
    const code = new URL(consented.json().url as string).searchParams.get('code');
    expect(code).toBeTruthy();

    const token = await exchange({
      grant_type: 'authorization_code',
      code: code ?? '',
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: VERIFIER,
      resource: RESOURCE,
    });
    expect(token.statusCode, token.body).toBe(200);
    return token.json() as Tokens;
  };

  const rpc = (body: unknown, headers: Record<string, string>) =>
    t.app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { accept: RPC_ACCEPT, 'content-type': 'application/json', ...headers },
      payload: body as Record<string, unknown>,
    });
  const listTools = (accessToken: string) =>
    rpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { authorization: `Bearer ${accessToken}` },
    );

  it('publishes discovery documents at the origin root and under the issuer', async () => {
    for (const url of [
      '/.well-known/oauth-authorization-server',
      '/.well-known/oauth-authorization-server/api/auth',
      '/.well-known/openid-configuration',
      '/api/auth/.well-known/openid-configuration',
    ]) {
      const as = await t.app.inject({ method: 'GET', url });
      expect(as.statusCode, url).toBe(200);
      expect(as.json().issuer).toBe('http://localhost:5173/api/auth');
      expect(as.json().code_challenge_methods_supported).toEqual(['S256']);
      expect(as.json().registration_endpoint).toBe(
        'http://localhost:5173/api/auth/oauth2/register',
      );
      expect(as.json().token_endpoint_auth_methods_supported).toContain('none');
    }

    // Both the bare and the resource-suffixed form (RFC 9728) must answer.
    for (const url of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/api/mcp',
    ]) {
      const prm = await t.app.inject({ method: 'GET', url });
      expect(prm.statusCode).toBe(200);
      expect(prm.json().resource).toBe(RESOURCE);
      expect(prm.json().authorization_servers).toEqual(['http://localhost:5173/api/auth']);
    }
  });

  it('points an unauthenticated MCP request at the protected-resource document', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, {});
    expect(res.statusCode).toBe(401);
    expect(res.headers['www-authenticate']).toContain(
      'resource_metadata="http://localhost:5173/.well-known/oauth-protected-resource/api/mcp"',
    );
  });

  it('carries a client through register, authorize, consent, token, MCP, refresh and revoke', async () => {
    const { client_id: clientId } = await register();
    const tokens = await authorize(clientId);
    // Opaque, not a JWT: a JWT could not be revoked before it expires.
    expect(tokens.access_token.split('.')).toHaveLength(1);
    expect(tokens.refresh_token).toBeTruthy();

    const listed = await listTools(tokens.access_token);
    expect(listed.statusCode).toBe(200);
    expect(listed.body).toContain('create_note');

    // The grant must survive the trip through app.inject into the REST layer,
    // which is where requireAuth re-resolves it.
    const created = await rpc(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'create_note', arguments: { title: 'Via OAuth' } },
      },
      { authorization: `Bearer ${tokens.access_token}` },
    );
    expect(created.statusCode).toBe(200);
    expect(created.body).toContain('Via OAuth');

    const refreshed = await exchange({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token ?? '',
      client_id: clientId,
      resource: RESOURCE,
    });
    expect(refreshed.statusCode, refreshed.body).toBe(200);
    const next = refreshed.json() as Tokens;
    expect(next.access_token).not.toBe(tokens.access_token);
    expect((await listTools(next.access_token)).statusCode).toBe(200);

    // RFC 7009 revocation by the client takes effect on the next request.
    const revoked = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/revoke',
      headers: FORM,
      payload: new URLSearchParams({
        token: next.access_token,
        token_type_hint: 'access_token',
        client_id: clientId,
      }).toString(),
    });
    expect(revoked.statusCode, revoked.body).toBe(200);
    expect((await listTools(next.access_token)).statusCode).toBe(401);
  });

  it('forces a consent step even when the client does not ask for one', async () => {
    // Registration is open, so a crafted authorize link must never mint a code
    // silently for a signed-in victim — not even after an earlier consent.
    const { client_id: clientId } = await register('Silent Connector');
    await authorize(clientId);

    // `prompt=none` cannot be combined with a consent the server insists on:
    // the client gets an error back, never a code.
    const again = await startAuthorize(clientId, { prompt: 'none' });
    expect(again.searchParams.get('code')).toBeNull();
    expect(again.searchParams.get('error')).toBeTruthy();
    const plain = await startAuthorize(clientId);
    expect(plain.pathname).toBe('/oauth/consent');
    expect(plain.searchParams.get('prompt')).toBe('consent');

    // The endpoint also takes a form POST; that door gets the same rule.
    const posted = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/authorize',
      headers: { cookie, ...FORM },
      payload: new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        scope: 'openid offline_access',
      }).toString(),
    });
    expect(posted.statusCode, posted.body).toBe(302);
    expect(posted.headers.location).toContain('/oauth/consent');
    expect(posted.headers.location).not.toContain(REDIRECT_URI);
  });

  it('refuses an authorization request without PKCE', async () => {
    const { client_id: clientId } = await register('No PKCE Connector');
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/auth/oauth2/authorize',
      headers: { cookie },
      query: {
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        scope: 'openid offline_access',
        state: 'st',
      },
    });
    expect(res.statusCode).toBe(302);
    const location = new URL(res.headers.location as string, 'http://localhost:5173');
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('code')).toBeNull();
  });

  it('rejects a code exchanged without the matching PKCE verifier', async () => {
    const { client_id: clientId } = await register('PKCE Connector');
    const consented = await consent(await startAuthorize(clientId), true);
    const code = new URL(consented.json().url as string).searchParams.get('code');

    const token = await exchange({
      grant_type: 'authorization_code',
      code: code ?? '',
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: 'not-the-verifier-that-was-committed-to-at-all',
    });
    expect(token.statusCode).toBe(400);
    expect(token.json().error).toBe('invalid_grant');
  });

  it('sends a refusal back to the client as access_denied, with no grant stored', async () => {
    const { client_id: clientId } = await register('Refused Connector');
    const denied = await consent(await startAuthorize(clientId), false);
    expect(denied.statusCode).toBe(200);
    const back = new URL(denied.json().url as string);
    expect(back.origin + back.pathname).toBe(REDIRECT_URI);
    expect(back.searchParams.get('error')).toBe('access_denied');

    const listed = await t.app.inject({
      method: 'GET',
      url: '/api/oauth/connections',
      headers: { cookie },
    });
    expect(listed.json().map((c: { clientId: string }) => c.clientId)).not.toContain(clientId);
  });

  it('rejects a consent whose signed query was tampered with', async () => {
    const { client_id: clientId } = await register('Tampered Connector');
    const consentUrl = await startAuthorize(clientId);
    consentUrl.searchParams.set('redirect_uri', 'https://evil.example/callback');
    const res = await consent(consentUrl, true);
    expect(res.statusCode).toBe(400);
  });

  it('keeps OAuth tokens out of the session-only surfaces', async () => {
    const { access_token: accessToken } = await authorize(
      (await register('Nosy Connector')).client_id,
    );
    for (const url of ['/api/tokens', '/api/oauth/connections']) {
      const res = await t.app.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it('lists a connector, cuts its access the moment it is disconnected, and lets it reconnect', async () => {
    const { client_id: clientId } = await register('Disposable Connector');
    const tokens = await authorize(clientId);

    const listed = await t.app.inject({
      method: 'GET',
      url: '/api/oauth/connections',
      headers: { cookie },
    });
    expect(listed.statusCode).toBe(200);
    const entry = listed.json().find((c: { clientId: string }) => c.clientId === clientId);
    expect(entry).toMatchObject({ name: 'Disposable Connector', redirectHosts: ['claude.ai'] });
    expect(entry.scopes).toEqual(['openid', 'offline_access']);

    const revoked = await t.app.inject({
      method: 'DELETE',
      url: `/api/oauth/connections/${clientId}`,
      headers: { cookie },
    });
    expect(revoked.statusCode).toBe(204);

    // Immediate, not "when the hour-long token expires" — and the refresh
    // token is gone too, so the connector cannot mint a new one.
    expect((await listTools(tokens.access_token)).statusCode).toBe(401);
    const refreshed = await exchange({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token ?? '',
      client_id: clientId,
    });
    expect(refreshed.statusCode).toBe(400);

    const again = await t.app.inject({
      method: 'DELETE',
      url: `/api/oauth/connections/${clientId}`,
      headers: { cookie },
    });
    expect(again.statusCode).toBe(404);

    // Re-authorization goes through consent again and works.
    const fresh = await authorize(clientId);
    expect((await listTools(fresh.access_token)).statusCode).toBe(200);
  });

  it('keeps serving the 1.6 endpoint paths that connected clients cached', async () => {
    const { client_id: clientId } = await register('Old Paths', {}, '/api/auth/mcp/register');
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/auth/mcp/authorize',
      headers: { cookie },
      query: {
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        scope: 'openid offline_access',
      },
    });
    expect(res.statusCode).toBe(302);
    const consentUrl = new URL(res.headers.location as string, 'http://localhost:5173');
    expect(consentUrl.pathname).toBe('/oauth/consent');
    const consented = await consent(consentUrl, true);
    const code = new URL(consented.json().url as string).searchParams.get('code');
    const token = await t.app.inject({
      method: 'POST',
      url: '/api/auth/mcp/token',
      headers: FORM,
      payload: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code ?? '',
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: VERIFIER,
      }).toString(),
    });
    expect(token.statusCode, token.body).toBe(200);
  });

  it('serves none of the provider endpoints OpenKeep has no use for', async () => {
    const probes = [
      ['POST', '/api/auth/oauth2/create-client'],
      ['GET', '/api/auth/oauth2/get-clients'],
      ['GET', '/api/auth/oauth2/get-consents'],
      ['POST', '/api/auth/oauth2/delete-consent'],
      ['GET', '/api/auth/admin/oauth2/resources'],
      ['GET', '/api/auth/oauth2/end-session'],
    ] as const;
    for (const [i, [method, url]] of probes.entries()) {
      const res = await t.app.inject({
        method,
        url,
        headers: { cookie },
        remoteAddress: `10.78.0.${i + 1}`,
        ...(method === 'POST' ? { payload: {} } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
  });
});

describe('oauth server on a plain-HTTP LAN address', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ APP_URL: 'http://openkeep.lan:3000' });
  });
  afterAll(async () => {
    await t.close();
  });

  it('boots without the OAuth server and still answers MCP with a PAT challenge', async () => {
    const prm = await t.app.inject({
      method: 'GET',
      url: '/.well-known/oauth-protected-resource/api/mcp',
    });
    expect(prm.statusCode).toBe(404);
    const register = await t.app.inject({
      method: 'POST',
      url: '/api/auth/oauth2/register',
      payload: { redirect_uris: [REDIRECT_URI], token_endpoint_auth_method: 'none' },
    });
    expect(register.statusCode).toBe(404);
  });
});
