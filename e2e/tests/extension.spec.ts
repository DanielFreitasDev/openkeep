import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import {
  type APIRequestContext,
  type BrowserContext,
  chromium,
  expect,
  type Page,
  request,
  test,
  type Worker,
} from '@playwright/test';

/**
 * The browser extension (apps/extension), loaded unpacked into a real Chromium
 * and pointed at the local dev instance with a personal access token.
 *
 * Two things cannot be driven by Playwright and are covered another way:
 *  - the browser's permission prompt: the test build grants `localhost` and
 *    `127.0.0.1` up front (OPENKEEP_EXTENSION_E2E_HOSTS), so the options page
 *    finds the access already there. The real prompt is a manual check
 *    (docs/EXTENSION.md);
 *  - the native context menu and keyboard shortcut: the test build exposes the
 *    two handlers they call on the worker's `globalThis`, and the tests invoke
 *    those.
 *
 * Run: pnpm --filter @openkeep/e2e exec playwright test extension --project=extension
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const extensionRoot = path.resolve(here, '../../apps/extension');
const instance = `http://localhost:${process.env.OPENKEEP_WEB_PORT ?? '5173'}`;

let pageServer: Server;
let pageOrigin: string;
let userDataDir: string;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;
let api: APIRequestContext;
let token: string;
let tokenId: string;

const ARTICLE = `<!doctype html><html><head><title>A Field Guide to Lighthouses</title></head>
<body><h1>Lighthouses</h1>
<p id="quote">The Fresnel lens bends light into a single beam.</p>
<p id="other">Keepers once trimmed the wicks by hand.</p>
<textarea id="field">alpha beta gamma</textarea>
</body></html>`;

// A real 1×1 PNG: the server decodes and re-encodes what it is given.
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const GALLERY = `<!doctype html><html><head><title>Lighthouse Gallery</title></head>
<body><h1>Gallery</h1>
<img id="photo" src="/pixel.png" alt="A tiny photo">
<img id="vector" src="/vector.svg" alt="A vector drawing">
</body></html>`;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  pageServer = createServer((req, res) => {
    if (req.url?.startsWith('/gallery')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(GALLERY);
    } else if (req.url?.startsWith('/pixel.png')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(PIXEL_PNG);
    } else if (req.url?.startsWith('/vector.svg')) {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    } else if (req.url?.startsWith('/article')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(ARTICLE);
    } else {
      // Answers every path with a page, like a site that is not OpenKeep.
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>Not OpenKeep</title><p>Hello</p>');
    }
  });
  await new Promise<void>((resolve) => pageServer.listen(0, '127.0.0.1', resolve));
  pageOrigin = `http://127.0.0.1:${(pageServer.address() as AddressInfo).port}`;

  execFileSync('node', [path.join(extensionRoot, 'scripts/build.mjs'), '--e2e'], {
    env: {
      ...process.env,
      OPENKEEP_EXTENSION_E2E_HOSTS: 'http://localhost/*,http://127.0.0.1/*',
    },
    stdio: 'pipe',
  });

  // A fresh account with a token, made the way a user would: a session creates
  // the token (tokens cannot be created with a token).
  api = await request.newContext({ baseURL: instance });
  const email = `ext-${randomUUID().slice(0, 12)}@example.com`;
  const signUp = await api.post('/api/auth/sign-up/email', {
    data: { email, password: 'password-123', name: 'Extension User' },
    headers: {
      'x-forwarded-for': `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.9`,
    },
  });
  expect(signUp.ok(), `sign-up failed: ${signUp.status()}`).toBeTruthy();
  const created = await api.post('/api/tokens', { data: { name: 'clipper e2e' } });
  expect(created.ok()).toBeTruthy();
  const body = (await created.json()) as { id: string; token: string };
  token = body.token;
  tokenId = body.id;

  userDataDir = mkdtempSync(path.join(tmpdir(), 'openkeep-ext-'));
  const unpacked = path.join(extensionRoot, 'dist-e2e/chromium');
  context = await chromium.launchPersistentContext(userDataDir, {
    // The bundled headless shell cannot load extensions; the `chromium`
    // channel is the full browser in new headless mode.
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${unpacked}`, `--load-extension=${unpacked}`],
    locale: 'en-US',
  });
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  await api?.dispose();
  pageServer?.close();
  if (userDataDir) rmSync(userDataDir, { recursive: true, force: true });
});

async function listNotes(): Promise<
  { id: string; title: string; bodyHtml: string; attachments: { kind: string; mime: string }[] }[]
> {
  const res = await api.get('/api/notes');
  expect(res.ok()).toBeTruthy();
  return res.json();
}

async function openOptions(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  return page;
}

async function connect(page: Page, origin: string, secret: string) {
  await page.getByLabel('Instance address').fill(origin);
  await page.getByLabel('Personal access token').fill(secret);
  await page.getByRole('button', { name: 'Save and test connection' }).click();
}

async function openArticle(): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${pageOrigin}/article`);
  return page;
}

async function tabIdOf(url: string): Promise<number> {
  return worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(url)}).id)`,
  ) as Promise<number>;
}

async function selectText(page: Page, selector: string) {
  await page.evaluate(`(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector(${JSON.stringify(selector)}));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  })()`);
}

async function openGallery(): Promise<{ page: Page; tab: string }> {
  const page = await context.newPage();
  await page.goto(`${pageOrigin}/gallery`);
  const tab = (await worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(page.url())}))`,
  )) as object;
  return { page, tab: JSON.stringify(tab) };
}

async function openPopupFor(article: Page): Promise<Page> {
  const tabId = await tabIdOf(article.url());
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${tabId}`);
  return popup;
}

test('options: an address that is not OpenKeep, a wrong token and a dead address are explained', async () => {
  const page = await openOptions();

  // Client-side checks, before any network.
  await connect(page, 'ftp://keep.example.com', token);
  await expect(page.getByRole('status')).toContainText('must start with https://');
  await connect(page, instance, 'not-a-token');
  await expect(page.getByRole('status')).toContainText('must start with okp_');

  // A site that is up but is not OpenKeep (it answers every path with a page).
  await connect(page, pageOrigin, token);
  await expect(page.getByRole('status')).toContainText('does not look like an OpenKeep instance');

  // Nothing listens there.
  await connect(page, 'http://localhost:1', token);
  await expect(page.getByRole('status')).toContainText('Could not reach localhost:1');

  // OpenKeep, but the token is not one it issued.
  await connect(page, instance, `okp_${'x'.repeat(43)}`);
  await expect(page.getByRole('status')).toContainText('did not accept the token');

  // None of that was saved.
  const stored = await worker.evaluate('chrome.storage.local.get(null)');
  expect(stored).toEqual({});
  await page.close();
});

test('options: connects with a valid token and remembers it', async () => {
  const page = await openOptions();
  await connect(page, `${instance}/`, token);
  await expect(page.getByRole('status')).toContainText('Connected to localhost');
  const stored = (await worker.evaluate('chrome.storage.local.get("openkeep")')) as {
    openkeep: { origin: string; token: string };
  };
  expect(stored.openkeep.origin).toBe(instance);
  expect(stored.openkeep.token).toBe(token);

  await page.reload();
  await expect(page.getByLabel('Instance address')).toHaveValue(instance);
  await expect(page.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  await page.close();
});

test('options and popup have no accessibility violations and reflow at 320px', async () => {
  const options = await openOptions();
  await options.setViewportSize({ width: 320, height: 640 });
  const scroll = await options.evaluate('document.documentElement.scrollWidth <= innerWidth');
  expect(scroll).toBe(true);
  const optionsScan = await new AxeBuilder({ page: options })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(optionsScan.violations).toEqual([]);
  await options.close();

  const article = await openArticle();
  await selectText(article, '#quote');
  const popup = await openPopupFor(article);
  await expect(popup.getByRole('button', { name: 'Save to OpenKeep' })).toBeVisible();
  const popupScan = await new AxeBuilder({ page: popup })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(popupScan.violations).toEqual([]);
  await popup.close();
  await article.close();
});

test('popup: saves the selected text with the page title, link, comment and label', async () => {
  const label = await api.post('/api/labels', {
    data: { name: `Reading ${randomUUID().slice(0, 6)}` },
  });
  const { name: labelName } = (await label.json()) as { name: string };

  const article = await openArticle();
  await selectText(article, '#quote');
  const popup = await openPopupFor(article);

  await expect(popup.getByLabel('Title')).toHaveValue('A Field Guide to Lighthouses');
  await expect(popup.getByText(`${pageOrigin}/article`)).toBeVisible();
  await expect(popup.locator('#selection-preview')).toHaveText(
    'The Fresnel lens bends light into a single beam.',
  );
  await popup.getByLabel('Add a note').fill('Check the lens history');
  await popup.getByLabel('Label').selectOption({ label: labelName });
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();

  await expect(popup.getByText('Saved to OpenKeep.')).toBeVisible();
  const link = popup.getByRole('link', { name: 'Open note' });
  const href = (await link.getAttribute('href')) as string;
  expect(href).toMatch(new RegExp(`^${instance}/\\?note=[0-9a-f-]{36}$`));

  const noteId = new URL(href).searchParams.get('note');
  const note = (await listNotes()).find((n) => n.id === noteId);
  expect(note?.title).toBe('A Field Guide to Lighthouses');
  expect(note?.bodyHtml).toContain(`href="${pageOrigin}/article"`);
  expect(note?.bodyHtml).toContain('Check the lens history');
  expect(note?.bodyHtml).toContain(
    '<blockquote><p>The Fresnel lens bends light into a single beam.</p></blockquote>',
  );
  const labelled = await api.get(`/api/notes?label=${encodeURIComponent(labelName)}`);
  expect(((await labelled.json()) as { id: string }[]).map((n) => n.id)).toContain(noteId);

  // The link opens the note in the instance.
  const opened = context.waitForEvent('page');
  await link.click();
  const noteTab = await opened;
  // The old-style link is rewritten in place to Keep's address (DECISIONS #64);
  // this browser holds no session, so the shell may send it to sign in first,
  // carrying the note with it.
  await expect(noteTab).toHaveURL(
    new RegExp(`^${instance}/(#NOTE/${noteId}$|login\\?redirect=.*${noteId})`),
  );
  await noteTab.close();
  await popup.close();
  await article.close();
});

test('popup: saves the whole page when nothing is selected', async () => {
  const article = await openArticle();
  const popup = await openPopupFor(article);
  await expect(popup.locator('#selection-group')).toBeHidden();
  await popup.getByLabel('Title').fill('Lighthouses, edited title');
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();
  await expect(popup.getByText('Saved to OpenKeep.')).toBeVisible();

  const note = (await listNotes()).find((n) => n.title === 'Lighthouses, edited title');
  expect(note).toBeTruthy();
  expect(note?.bodyHtml).toContain(`<a href="${pageOrigin}/article"`);
  expect(note?.bodyHtml).not.toContain('<blockquote>');
  await popup.close();
  await article.close();
});

test('context menu handler: saves the selection and the source URL, then shows a toast', async () => {
  const article = await openArticle();
  await selectText(article, '#other');
  const tab = await worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(article.url())}))`,
  );
  const saved = (await worker.evaluate(
    `globalThis.__openkeepTest.menuClick({ selectionText: 'Keepers once trimmed the wicks by hand.', pageUrl: ${JSON.stringify(article.url())} }, ${JSON.stringify(tab)})`,
  )) as { noteId: string; noteUrl: string };

  const toast = article.locator('#openkeep-clipper-toast');
  await expect(toast.getByRole('status')).toContainText('Saved to OpenKeep.');
  await expect(toast.getByRole('link', { name: 'Open note' })).toHaveAttribute(
    'href',
    saved.noteUrl,
  );

  const note = (await listNotes()).find((n) => n.id === saved.noteId);
  expect(note?.title).toBe('A Field Guide to Lighthouses');
  expect(note?.bodyHtml).toContain(`href="${pageOrigin}/article"`);
  expect(note?.bodyHtml).toContain('Keepers once trimmed the wicks by hand.');
  await article.close();
});

test('shortcut handler: saves the page and what is selected inside a text field', async () => {
  const article = await openArticle();
  await article.evaluate(`(() => {
    const f = document.querySelector('#field');
    f.focus();
    f.setSelectionRange(0, 5);
  })()`);
  const tab = await worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(article.url())}))`,
  );
  const saved = (await worker.evaluate(
    `globalThis.__openkeepTest.command(${JSON.stringify(tab)})`,
  )) as { noteId: string };

  await expect(article.locator('#openkeep-clipper-toast').getByRole('status')).toContainText(
    'Saved to OpenKeep.',
  );
  const note = (await listNotes()).find((n) => n.id === saved.noteId);
  expect(note?.bodyHtml).toContain('<blockquote><p>alpha</p></blockquote>');
  await article.close();
});

test('context menus: the three items are registered with Keep’s contexts and OpenKeep’s name', async () => {
  const menus = await worker.evaluate('globalThis.__openkeepTest.menus()');
  expect(menus).toEqual([
    { id: 'save-image', title: 'Save image to OpenKeep', contexts: ['image'] },
    { id: 'save-selection', title: 'Save selection to OpenKeep', contexts: ['selection'] },
    { id: 'new-blank-note', title: 'New blank note', contexts: ['action'] },
  ]);
});

test('context menu handler: "Save image" makes a note with the page link and attaches the picture', async () => {
  const { page, tab } = await openGallery();
  const saved = (await worker.evaluate(
    `globalThis.__openkeepTest.imageClick({ srcUrl: ${JSON.stringify(`${pageOrigin}/pixel.png`)}, pageUrl: ${JSON.stringify(page.url())}, frameId: 0 }, ${tab})`,
  )) as { noteId: string; noteUrl: string; imageAttached: boolean };
  expect(saved.imageAttached).toBe(true);

  const toast = page.locator('#openkeep-clipper-toast');
  await expect(toast.getByRole('status')).toContainText('Image saved to OpenKeep.');
  await expect(toast.getByRole('link', { name: 'Open note' })).toHaveAttribute(
    'href',
    saved.noteUrl,
  );

  const note = (await listNotes()).find((n) => n.id === saved.noteId);
  expect(note?.title).toBe('Lighthouse Gallery');
  expect(note?.bodyHtml).toContain(`href="${pageOrigin}/gallery"`);
  // The picture is an attachment, not just a link to somebody else's server.
  expect(note?.bodyHtml).not.toContain('pixel.png');
  expect(note?.attachments).toHaveLength(1);
  expect(note?.attachments[0]).toMatchObject({ kind: 'image' });
  await page.close();
});

test('context menu handler: "Save image" still saves the note, with the image link, when the bytes cannot be had', async () => {
  const { page, tab } = await openGallery();
  // An SVG is a definite no; an address nothing answers at is "cannot read it".
  for (const [url, why] of [
    [`${pageOrigin}/vector.svg`, 'only JPEG, PNG, GIF and WebP'],
    ['http://127.0.0.1:1/gone.png', 'does not let the extension read it'],
  ] as const) {
    const saved = (await worker.evaluate(
      `globalThis.__openkeepTest.imageClick({ srcUrl: ${JSON.stringify(url)}, pageUrl: ${JSON.stringify(page.url())}, frameId: 0 }, ${tab})`,
    )) as { noteId: string; imageAttached: boolean };
    expect(saved.imageAttached).toBe(false);

    // Said out loud in the page, with the link to the note that was saved anyway.
    const toast = page.locator('#openkeep-clipper-toast');
    await expect(toast.getByRole('alert')).toContainText(why);
    await expect(toast.getByRole('alert')).toContainText('links to it instead');
    await expect(toast.getByRole('link', { name: 'Open note' })).toBeVisible();

    const note = (await listNotes()).find((n) => n.id === saved.noteId);
    expect(note?.bodyHtml).toContain(`href="${pageOrigin}/gallery"`);
    expect(note?.bodyHtml).toContain(`href="${url}"`);
    expect(note?.attachments).toHaveLength(0);
  }
  await page.close();
});

test('toolbar menu handler: "New blank note" opens an empty popup and creates nothing until saved', async () => {
  const before = (await listNotes()).length;
  const article = await openArticle();
  const tab = (await worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(article.url())}))`,
  )) as { id: number };

  const blankUrl = `chrome-extension://${extensionId}/popup.html?blank=1`;
  const route = (await worker.evaluate(
    `globalThis.__openkeepTest.blankNoteClick({}, ${JSON.stringify(tab)})`,
  )) as string | null;
  // Where the browser can open the toolbar popup from code it does; where it
  // cannot (headless has no toolbar), a small popup window shows the same page.
  expect(['popup', 'window']).toContain(route);
  expect(await worker.evaluate(`chrome.action.getPopup({ tabId: ${tab.id} })`)).toBe(
    `chrome-extension://${extensionId}/popup.html`,
  );
  expect((await listNotes()).length).toBe(before);

  // Whatever opened, drive the same page directly.
  for (const open of context.pages()) if (open.url() === blankUrl) await open.close();
  const popup = await context.newPage();
  await popup.goto(blankUrl);
  await expect(popup.getByRole('heading', { name: 'New blank note' })).toBeVisible();
  await expect(popup.getByLabel('Title')).toHaveValue('');
  await expect(popup.getByLabel('Note', { exact: true })).toHaveValue('');
  // Not tied to the page: no source address, no selection.
  await expect(popup.locator('#source')).toBeHidden();
  await expect(popup.locator('#selection-group')).toBeHidden();

  // Saving nothing is refused, so the board never gets an empty note.
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();
  await expect(popup.getByRole('alert')).toContainText('Write a title or some text first.');
  expect((await listNotes()).length).toBe(before);

  await popup.getByLabel('Title').fill('Packing list');
  await popup.getByLabel('Note', { exact: true }).fill('passport\n\ncharger');
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();
  await expect(popup.getByText('Saved to OpenKeep.')).toBeVisible();

  const notes = await listNotes();
  expect(notes.length).toBe(before + 1);
  const note = notes.find((n) => n.title === 'Packing list');
  expect(note?.bodyHtml).toBe('<p>passport</p><p>charger</p>');
  expect(note?.bodyHtml).not.toContain(pageOrigin);
  await popup.close();
  await article.close();
});

test('failures are reported: instance offline, then a revoked token, in the popup and the toast', async () => {
  const article = await openArticle();
  const popup = await openPopupFor(article);

  // The instance becomes unreachable mid-way.
  await popup.route('**/api/notes', (route) => route.abort('connectionrefused'));
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();
  await expect(popup.getByRole('alert')).toContainText('Could not reach localhost');
  await expect(popup.getByRole('button', { name: 'Open options' })).toBeVisible();
  await popup.unroute('**/api/notes');

  // The token is revoked in OpenKeep.
  expect((await api.delete(`/api/tokens/${tokenId}`)).ok()).toBeTruthy();
  await popup.getByRole('button', { name: 'Save to OpenKeep' }).click();
  await expect(popup.getByRole('alert')).toContainText('did not accept the token');

  const tab = await worker.evaluate(
    `chrome.tabs.query({}).then((tabs) => tabs.find((t) => t.url === ${JSON.stringify(article.url())}))`,
  );
  await worker.evaluate(`globalThis.__openkeepTest.command(${JSON.stringify(tab)})`);
  await expect(article.locator('#openkeep-clipper-toast').getByRole('alert')).toContainText(
    'did not accept the token',
  );
  await popup.close();
  await article.close();
});

test('options: disconnect removes the token from the browser', async () => {
  const page = await openOptions();
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await expect(page.getByRole('status')).toContainText('Disconnected');
  expect(await worker.evaluate('chrome.storage.local.get(null)')).toEqual({});

  // Without settings the popup sends the user to the options.
  const article = await openArticle();
  const popup = await openPopupFor(article);
  await expect(popup.getByRole('alert')).toContainText('not set up yet');
  await expect(popup.getByRole('button', { name: 'Open options' })).toBeVisible();
  await popup.close();
  await article.close();
  await page.close();
});
