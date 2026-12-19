import { vi } from 'vitest';

/** A tiny in-memory stand-in for the parts of `chrome.*` the extension touches. */
export function installChrome(overrides: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = {};
  const chromeStub = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        }),
        remove: vi.fn(async (key: string) => {
          delete store[key];
        }),
        setAccessLevel: vi.fn(async () => undefined),
      },
    },
    permissions: {
      contains: vi.fn(async () => true),
      request: vi.fn(async () => true),
      remove: vi.fn(async () => true),
    },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
    },
    scripting: {
      executeScript: vi.fn<(...args: unknown[]) => Promise<unknown[]>>(async () => []),
    },
    ...overrides,
  };
  vi.stubGlobal('chrome', chromeStub);
  return { chrome: chromeStub, store };
}
