import type {
  CopyToGoogleDocs,
  GoogleDocCopy,
  GoogleFeature,
  GoogleIntegration,
} from '@openkeep/shared';
import { GOOGLE_SCOPES } from '@openkeep/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api.js';
import { authClient } from './auth-client.js';
import { currentAppHref } from './keep-history.js';

export const googleIntegrationQuery = queryOptions({
  queryKey: ['google-integration'],
  queryFn: () => api<GoogleIntegration>('/api/integrations/google'),
  staleTime: 60_000,
});

export const copyToGoogleDocsApi = (noteId: string, body: CopyToGoogleDocs) =>
  api<GoogleDocCopy>(`/api/notes/${noteId}/google-docs`, { method: 'POST', body });

export const setGoogleTasksSyncApi = (enabled: boolean) =>
  api<GoogleIntegration>('/api/integrations/google/tasks-sync', {
    method: 'PUT',
    body: { enabled },
  });

export const disconnectGoogleApi = () =>
  api<GoogleIntegration>('/api/integrations/google/disconnect', { method: 'POST' });

/** What to finish once Google's consent screen sends the person back. */
export type GooglePendingAction =
  | { action: 'copy-doc'; noteIds: string[] }
  | { action: 'tasks-sync' }
  | { action: 'reconnect' };

const PENDING_KEY = 'openkeep-google-pending';
/** A consent screen left open longer than this no longer resumes anything. */
const PENDING_TTL_MS = 15 * 60 * 1000;

/** Query parameters Better Auth adds to the error callback; dropped once read. */
const ERROR_PARAMS = ['error', 'error_description'];

/**
 * Sends the person to Google's consent screen for the scopes these features
 * need (incremental: what was granted before stays granted), then back to
 * this very page. Better Auth's `linkSocial` runs the OAuth dance and keeps
 * the tokens server-side; the action to resume rides in sessionStorage, which
 * is per tab and survives the round trip.
 */
export async function connectGoogle(
  features: GoogleFeature[],
  pending: GooglePendingAction,
  loginHint?: string,
): Promise<void> {
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...pending, at: Date.now() }));
  // The router's href, not the bar's: an open note lives in the fragment,
  // which the OAuth round trip does not carry back.
  const here = currentAppHref();
  const { error } = await authClient.linkSocial({
    provider: 'google',
    scopes: features.map((f) => GOOGLE_SCOPES[f]),
    callbackURL: here,
    errorCallbackURL: here,
    ...(loginHint ? { loginHint } : {}),
    // A refresh token, so the integrations keep working after the hour an
    // access token lasts; `prompt=consent` is what makes Google send one again.
    additionalParams: { access_type: 'offline', prompt: 'consent' },
  });
  if (error) {
    sessionStorage.removeItem(PENDING_KEY);
    throw new Error(error.message ?? 'Could not start the Google connection');
  }
}

/**
 * The action left before the consent screen, at most once, plus the error
 * Google or Better Auth sent back instead (the URL is cleaned of it).
 */
export function takeGoogleReturn(): { pending: GooglePendingAction; error: string | null } | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: (GooglePendingAction & { at?: number }) | null = null;
  try {
    parsed = JSON.parse(raw) as GooglePendingAction & { at?: number };
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.at !== 'number' || Date.now() - parsed.at > PENDING_TTL_MS) {
    return null;
  }
  const url = new URL(window.location.href);
  const error = url.searchParams.get('error');
  if (ERROR_PARAMS.some((p) => url.searchParams.has(p))) {
    for (const p of ERROR_PARAMS) url.searchParams.delete(p);
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`,
    );
  }
  const { at: _at, ...pending } = parsed;
  return { pending: pending as GooglePendingAction, error };
}
