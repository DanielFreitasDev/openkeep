/**
 * The two things the extension remembers, in `storage.local`: never `sync`,
 * which would copy the token into the user's browser account.
 */
export interface Settings {
  /** `https://keep.example.com` — a bare origin. */
  origin: string;
  token: string;
}

export interface StoredState {
  settings: Settings | null;
  /** The label picked last time, offered again. */
  lastLabelId: string | null;
}

const KEY = 'openkeep';

interface Raw {
  origin?: unknown;
  token?: unknown;
  lastLabelId?: unknown;
}

export async function loadState(): Promise<StoredState> {
  const stored = (await chrome.storage.local.get(KEY))[KEY] as Raw | undefined;
  const origin = typeof stored?.origin === 'string' ? stored.origin : '';
  const token = typeof stored?.token === 'string' ? stored.token : '';
  return {
    settings: origin !== '' && token !== '' ? { origin, token } : null,
    lastLabelId: typeof stored?.lastLabelId === 'string' ? stored.lastLabelId : null,
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { lastLabelId } = await loadState();
  await chrome.storage.local.set({ [KEY]: { ...settings, lastLabelId } });
}

export async function rememberLabel(labelId: string | null): Promise<void> {
  const { settings } = await loadState();
  if (!settings) return;
  await chrome.storage.local.set({ [KEY]: { ...settings, lastLabelId: labelId } });
}

export async function clearSettings(): Promise<void> {
  await chrome.storage.local.remove(KEY);
}

/**
 * Keeps `storage.local` out of reach of content scripts (the extension runs
 * none, so this is belt and braces). Not every browser has the call.
 */
export async function restrictStorageToTrustedContexts(): Promise<void> {
  try {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  } catch {
    // Older browsers and Firefox: the default is already trusted contexts only.
  }
}
