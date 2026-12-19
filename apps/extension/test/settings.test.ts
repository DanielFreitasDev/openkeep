import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearSettings,
  loadState,
  rememberLabel,
  restrictStorageToTrustedContexts,
  saveSettings,
} from '../src/lib/settings';
import { installChrome } from './chrome';

const SETTINGS = { origin: 'https://keep.example.com', token: `okp_${'a'.repeat(43)}` };

describe('settings', () => {
  let env: ReturnType<typeof installChrome>;
  beforeEach(() => {
    env = installChrome();
  });

  it('starts unconfigured', async () => {
    expect(await loadState()).toEqual({ settings: null, lastLabelId: null });
  });

  it('keeps the token in storage.local only (never in sync)', async () => {
    const withSync = installChrome({
      storage: {
        local: env.chrome.storage.local,
        sync: { set: () => Promise.reject(new Error('sync must not be used')) },
      },
    });
    await saveSettings(SETTINGS);
    expect(withSync.chrome.storage.local.set).toHaveBeenCalledOnce();
    expect((await loadState()).settings).toEqual(SETTINGS);
  });

  it('remembers the last label without losing the settings, and saving again keeps it', async () => {
    await saveSettings(SETTINGS);
    await rememberLabel('label-1');
    await saveSettings({ ...SETTINGS, origin: 'https://other.example.com' });
    expect(await loadState()).toEqual({
      settings: { ...SETTINGS, origin: 'https://other.example.com' },
      lastLabelId: 'label-1',
    });
  });

  it('does not store a label when there are no settings', async () => {
    await rememberLabel('label-1');
    expect(env.chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('ignores damaged stored values', async () => {
    env.store.openkeep = { origin: 42, token: null, lastLabelId: {} };
    expect(await loadState()).toEqual({ settings: null, lastLabelId: null });
  });

  it('forgets everything on disconnect', async () => {
    await saveSettings(SETTINGS);
    await clearSettings();
    expect((await loadState()).settings).toBeNull();
  });

  it('restricts storage to trusted contexts, and shrugs where the browser cannot', async () => {
    await restrictStorageToTrustedContexts();
    expect(env.chrome.storage.local.setAccessLevel).toHaveBeenCalledWith({
      accessLevel: 'TRUSTED_CONTEXTS',
    });
    env.chrome.storage.local.setAccessLevel.mockRejectedValueOnce(new Error('unsupported'));
    await expect(restrictStorageToTrustedContexts()).resolves.toBeUndefined();
  });
});
