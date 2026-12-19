// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeGoogleReturn } from './google-api.js';

const KEY = 'openkeep-google-pending';

describe('takeGoogleReturn', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState(null, '', '/?note=abc');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is null when nothing was started', () => {
    expect(takeGoogleReturn()).toBeNull();
  });

  it('hands back the pending action once', () => {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ action: 'copy-doc', noteId: 'n1', at: Date.now() }),
    );
    expect(takeGoogleReturn()).toEqual({
      pending: { action: 'copy-doc', noteId: 'n1' },
      error: null,
    });
    expect(takeGoogleReturn()).toBeNull();
  });

  it('reports the error Google sent back and cleans it off the URL', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ action: 'tasks-sync', at: Date.now() }));
    window.history.replaceState(
      null,
      '',
      '/?note=abc&error=email_does_not_match&error_description=x',
    );
    expect(takeGoogleReturn()).toEqual({
      pending: { action: 'tasks-sync' },
      error: 'email_does_not_match',
    });
    expect(`${window.location.pathname}${window.location.search}`).toBe('/?note=abc');
  });

  it('forgets an action left on a consent screen for too long', () => {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ action: 'reconnect', at: Date.now() - 16 * 60 * 1000 }),
    );
    expect(takeGoogleReturn()).toBeNull();
  });

  it('ignores a value that is not ours', () => {
    sessionStorage.setItem(KEY, '{not json');
    expect(takeGoogleReturn()).toBeNull();
  });
});
