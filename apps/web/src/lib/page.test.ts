// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';

// Each page below loads the module anew, and would load all of this with it.
vi.mock('@openkeep/shared', () => ({ newId: () => crypto.randomUUID() }));

type Granted = (lock: object | null) => unknown;

/** The locks of a browser, which lets go of those of a tab that is closed. */
function browserLocks() {
  const holders = new Map<string, string>();
  let waiting: { name: string; grant: () => void }[] = [];
  return {
    of: (tab: string) => ({
      request: async (name: string, options: LockOptions, granted: Granted) => {
        const grant = () => {
          holders.set(name, tab);
          void granted({ name });
        };
        if (!holders.has(name)) grant();
        else if (options.ifAvailable) void granted(null);
        else waiting.push({ name, grant });
      },
    }),
    close: (tab: string) => {
      for (const [name, holder] of holders) {
        if (holder !== tab) continue;
        holders.delete(name);
        const next = waiting.find((w) => w.name === name);
        waiting = waiting.filter((w) => w !== next);
        next?.grant();
      }
    },
  };
}

/** The module as another page of the app would load it. */
const openPage = (locks?: object): Promise<typeof import('./page.js')> => {
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  vi.resetModules();
  return import('./page.js');
};

describe('the pages of the app', () => {
  it('see one another, and one alone takes over from a page that is gone', async () => {
    const browser = browserLocks();
    const a = await openPage(browser.of('a'));
    const b = await openPage(browser.of('b'));
    const c = await openPage(browser.of('c'));
    expect(await a.takeOver(a.PAGE)).toBe(true);
    expect(await b.takeOver(a.PAGE)).toBe(false);
    const [byB, byC] = [vi.fn(), vi.fn()];
    void b.takeOver(a.PAGE, { wait: true }).then(byB);
    void c.takeOver(a.PAGE, { wait: true }).then(byC);

    browser.close('a');
    await vi.waitFor(() => expect(byB).toHaveBeenCalledWith(true));
    expect(byC).not.toHaveBeenCalled();
    expect(await b.takeOver(a.PAGE)).toBe(true);
    expect(await c.takeOver(a.PAGE)).toBe(false);
    browser.close('b');
    await vi.waitFor(() => expect(byC).toHaveBeenCalledWith(true));
  });

  it('do so over plain http, where a browser has no locks', async () => {
    const a = await openPage();
    const b = await openPage();
    expect(await b.takeOver(a.PAGE)).toBe(false);
    expect(await b.takeOver('a page that is gone')).toBe(true);
    expect(await a.takeOver('a page that is gone')).toBe(false);
    expect(await b.takeOver('a page that is gone')).toBe(true);
  });
});
