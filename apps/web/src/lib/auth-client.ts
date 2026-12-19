import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({
  basePath: '/api/auth',
  // Carries a signed OAuth authorization request (the `sig`-stamped query the
  // provider sends to /login) through sign-in and sign-up, so the provider can
  // resume the connector's authorization once the session exists.
  plugins: [oauthProviderClient(), twoFactorClient(), passkeyClient()],
});

export type Session = typeof authClient.$Infer.Session;

/** Query parameters the OAuth provider adds when it signs an authorization request. */
const SIGNED_QUERY_PARAMS = ['sig', 'exp', 'ba_iat', 'ba_param', 'ba_pl'];

/** True when this page was reached with a signed OAuth authorization request. */
export function hasSignedOAuthQuery(search: string): boolean {
  return new URLSearchParams(search).has('sig');
}

/**
 * The authorization request behind a signed query, unsigned again: what to
 * send back to the authorize endpoint when the visitor turns out to be signed
 * in already. The server re-checks everything and still insists on consent.
 */
export function authorizeUrlFromSignedQuery(search: string): string {
  const params = new URLSearchParams(search);
  for (const key of SIGNED_QUERY_PARAMS) params.delete(key);
  const prompt = (params.get('prompt') ?? '')
    .split(' ')
    .filter((value) => value && value !== 'login');
  if (prompt.length > 0) params.set('prompt', prompt.join(' '));
  else params.delete('prompt');
  return `/api/auth/oauth2/authorize?${params.toString()}`;
}
