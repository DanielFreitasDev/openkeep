import type { BrowserContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Helpers for the local-first specs (DECISIONS #63). Evaluated as source text:
 * this package has no DOM lib.
 */

/**
 * Everything this origin keeps in the browser, as one string: every account
 * database (blobs reduced to their size), localStorage, and the names and URLs
 * of the Cache API entries. What a person with devtools could read.
 */
export function dumpLocalData(page: Page): Promise<string> {
  return page.evaluate(`(async () => {
    const out = { databases: {}, localStorage: {}, caches: {} };
    const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [];
    for (const { name } of dbs) {
      if (!name) continue;
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const stores = {};
      for (const store of Array.from(db.objectStoreNames)) {
        stores[store] = await new Promise((res) => {
          const req = db.transaction(store).objectStore(store).getAll();
          req.onsuccess = () => res(req.result);
          req.onerror = () => res(null);
        });
      }
      db.close();
      out.databases[name] = stores;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      out.localStorage[k] = localStorage.getItem(k);
    }
    if (typeof caches !== 'undefined') {
      for (const name of await caches.keys()) {
        const c = await caches.open(name);
        out.caches[name] = (await c.keys()).map((r) => r.url);
      }
    }
    return JSON.stringify(out, (k, v) => (v instanceof Blob ? 'blob:' + v.size : v));
  })()`);
}

/** Names of the per-account databases this origin holds. */
export function accountDatabases(page: Page): Promise<string[]> {
  return page.evaluate(`(async () =>
    (await indexedDB.databases())
      .map((d) => d.name)
      .filter((n) => n && n.startsWith('openkeep-account-')))()`);
}

/** Wait until the account's local copy holds a note with this text. */
export async function waitForLocalCopy(page: Page, text: string) {
  await expect.poll(async () => (await dumpLocalData(page)).includes(text)).toBe(true);
}

/** The server's view of one note, by title. */
export async function serverNote(context: BrowserContext, title: string) {
  const res = await context.request.get('/api/notes');
  const notes = (await res.json()) as {
    id: string;
    title: string;
    bodyHtml: string;
    archived: boolean;
    trashedAt: string | null;
    hiddenThings: string[];
    attachments: { id: string; kind: string }[];
  }[];
  return notes.find((n) => n.title === title);
}

/** Keep's offline snackbar, up about three seconds after the connection goes (MATRIX OFF-01). */
export const offlineSnackbar = (page: Page) => page.getByTestId('offline-snackbar');

/**
 * "Offline" for the dev server, which has no service worker to boot from: the
 * page believes it is offline (`navigator.onLine` false, an `offline` event)
 * and every API request fails, while Vite itself stays reachable so the page
 * can still be reloaded. The flag lives in sessionStorage so it survives the
 * reload, exactly like a browser that is still offline.
 */
export async function installOfflineSwitch(context: BrowserContext) {
  await context.addInitScript(`(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get() { return sessionStorage.getItem('__e2e_offline') !== '1'; },
    });
  })()`);
}

const abortApi = (route: { abort: (code: string) => Promise<void> }) =>
  route.abort('internetdisconnected');

export async function goOffline(context: BrowserContext, page: Page) {
  await context.route('**/api/**', abortApi);
  await page.evaluate(
    `sessionStorage.setItem('__e2e_offline', '1'); window.dispatchEvent(new Event('offline'))`,
  );
}

export async function goOnline(context: BrowserContext, page: Page) {
  await context.unroute('**/api/**', abortApi);
  await page.evaluate(
    `sessionStorage.removeItem('__e2e_offline'); window.dispatchEvent(new Event('online'))`,
  );
}
