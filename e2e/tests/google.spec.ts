import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { FakeGoogle } from '../../apps/server/test/fake-google.js';
import { startFakeGoogle } from '../../apps/server/test/fake-google.js';
import { FAKE_GOOGLE_PORT } from './google-env.js';
import { cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * Copy to Google Docs and reminders in Google Tasks, against the fake Google
 * the API is pointed at (google-env.ts). The browser's trip to Google's
 * consent screen is rerouted to the fake, which answers as the account the
 * test chooses; everything after that — Better Auth's callback, the token
 * exchange, Drive and Tasks — runs for real against the fake.
 */

let fake: FakeGoogle;

test.beforeAll(async ({ request }) => {
  const meta = await request.get('/api/meta');
  const google = ((await meta.json()) as { oauth: { google: boolean } }).oauth.google;
  if (!google) {
    throw new Error(
      'The API under test has no Google client: start it with the variables in e2e/tests/google-env.ts',
    );
  }
  fake = await startFakeGoogle({ port: FAKE_GOOGLE_PORT });
});

test.afterAll(async () => {
  await fake?.close();
});

/** Signs up, gives the person a Google account with the same email, and reroutes Google's consent screen to the fake. */
async function setUp(context: BrowserContext, page: Page): Promise<string> {
  const email = await signUpFreshUser(context, 'Google User');
  fake.accounts.set(email, { sub: `g-${email}`, email, name: 'Google User' });
  fake.next = email;
  await page.route('https://accounts.google.com/**', (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      status: 302,
      headers: { location: `${fake.origin}${url.pathname}${url.search}` },
    });
  });
  // On the context: "Open Doc" opens a tab of its own, which `page.route` never sees.
  await context.route('https://docs.google.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Google Docs</title>' }),
  );
  return email;
}

async function createNote(context: BrowserContext, data: Record<string, unknown>): Promise<string> {
  const res = await context.request.post('/api/notes', { data });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

test('Copy to Google Docs connects Google on first use, then copies, and the editor stays open', async ({
  context,
  page,
}) => {
  const email = await setUp(context, page);
  const id = await createNote(context, {
    title: 'OKP Docs export',
    bodyHtml: '<p>teste sintético</p>',
  });
  await page.goto(`/?note=${id}`);
  const editor = page.getByRole('dialog');
  await expect(editor.getByText('teste sintético')).toBeVisible();

  // Keep's order: the item sits after "Show checkboxes", before "Version history".
  await editor.getByRole('button', { name: 'More', exact: true }).click();
  const items = page.getByRole('menuitem');
  const names = await items.allTextContents();
  expect(names.indexOf('Copy to Google Docs')).toBe(names.indexOf('Version history') - 1);
  expect(names.indexOf('Show checkboxes')).toBeLessThan(names.indexOf('Copy to Google Docs'));
  await page.getByRole('menuitem', { name: 'Copy to Google Docs' }).click();

  // Not connected yet: the consent screen (the fake) and back to the same note.
  await expect(page.getByText('Copied to Google Docs')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#NOTE/${id}$`));
  await expect(page.getByRole('dialog').getByText('teste sintético')).toBeVisible();
  const docs = fake.docs.filter((d) => d.sub === `g-${email}`);
  expect(docs.map((d) => d.name)).toEqual(['OKP Docs export']);
  expect(docs[0]?.html).toContain('<h1><b>OKP Docs export</b></h1>');

  // "Open Doc" opens the Doc in a new tab; nothing opened before that.
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Open Doc' }).click();
  await expect(await popup).toHaveURL(`https://docs.google.com/document/d/${docs[0]?.id}/edit`);

  // Connected now: the next copy goes straight through, with Keep's interim snackbar.
  await page.bringToFront();
  await page.getByRole('dialog').getByRole('button', { name: 'More', exact: true }).click();
  const before = fake.calls.filter((c) => c === 'GET /o/oauth2/v2/auth').length;
  await page.getByRole('menuitem', { name: 'Copy to Google Docs' }).click();
  await expect(page.getByText('Copied to Google Docs')).toBeVisible();
  await expect.poll(() => fake.docs.filter((d) => d.sub === `g-${email}`).length).toBe(2);
  expect(fake.calls.filter((c) => c === 'GET /o/oauth2/v2/auth').length).toBe(before);
});

test('a copy Google cannot make ends in an error snackbar, and the card menu offers the copy too', async ({
  context,
  page,
}) => {
  await setUp(context, page);
  await createNote(context, { title: 'Card copy', bodyHtml: '<p>from the card</p>' });
  await page.goto('/');

  const card = cardRootByTitle(page, 'Card copy');
  await card.hover();
  await card.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Copy to Google Docs' }).click();
  await expect(page.getByText('Copied to Google Docs')).toBeVisible();

  fake.failNext(/upload\/drive/, 503, {
    error: { code: 503, errors: [{ reason: 'backendError' }] },
  });
  await card.hover();
  await card.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Copy to Google Docs' }).click();
  await expect(page.getByText('Copy to Google Docs failed', { exact: true })).toBeVisible();
});

/** Turns "Save reminders in Google Tasks" on, by way of Google's consent screen. */
async function saveInGoogleTasks(page: Page, email: string) {
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Google', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('google-status')).toHaveText(/Not connected/);
  // No Tasks grant yet: the switch goes through Google's consent screen first.
  // click(), not check(): the box only turns on once Google has granted access.
  await dialog.getByRole('checkbox', { name: 'Save reminders in Google Tasks' }).click();
  await expect(page.getByRole('dialog').getByTestId('google-status')).toHaveText(
    `Connected to the Google account ${email}.`,
  );
  await expect(
    page.getByRole('dialog').getByRole('checkbox', { name: 'Save reminders in Google Tasks' }),
  ).toBeChecked();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
}

const tasksOf = (email: string) =>
  [...fake.tasks.values()].filter((task) => task.sub === `g-${email}`).map((task) => task.title);

test('reminders go to Google Tasks once switched on, and the reminder menu says so', async ({
  context,
  page,
}) => {
  const email = await setUp(context, page);
  await createNote(context, {
    title: 'OKP lembrete Tarefas',
    bodyHtml: '<p>teste sintético de lembrete</p>',
  });
  await page.goto('/');
  await saveInGoogleTasks(page, email);

  const card = cardRootByTitle(page, 'OKP lembrete Tarefas');
  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await expect(page.getByText('Your reminders are saved in Google Tasks')).toBeVisible();
  await expect(page.getByText('Your reminders are saved in OpenKeep')).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Tomorrow' }).click();

  const title = 'OKP lembrete Tarefas - teste sintético de lembrete';
  await expect.poll(() => tasksOf(email), { timeout: 20_000 }).toEqual([title]);
  const task = [...fake.tasks.values()].find((t) => t.title === title);
  expect(task?.notes).toMatch(/\/\?note=[0-9a-f-]{36}$/);

  // Disconnect: Google revokes the grant, the switch goes off.
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('menuitem', { name: 'Google', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect Google' }).click();
  await expect(page.getByRole('dialog').getByTestId('google-status')).toHaveText(/Not connected/);
  await expect(
    page.getByRole('dialog').getByRole('checkbox', { name: 'Save reminders in Google Tasks' }),
  ).not.toBeChecked();
  expect(fake.grantedScopes(email)).toEqual([]);
});

test('deleting a note asks about the task its reminder has in Google Tasks', async ({
  context,
  page,
}) => {
  const email = await setUp(context, page);
  for (const title of ['Keep my task', 'Take my task']) {
    const id = await createNote(context, { title, bodyHtml: '' });
    const reminder = {
      remindAt: new Date(Date.now() + 86_400_000),
      timezone: 'America/Fortaleza',
    };
    await context.request.put(`/api/notes/${id}/reminder`, { data: reminder });
  }
  await page.goto('/');
  await saveInGoogleTasks(page, email);
  await expect
    .poll(() => tasksOf(email).sort(), { timeout: 20_000 })
    .toEqual(['Keep my task', 'Take my task']);

  const question = page.getByRole('alertdialog', { name: 'Delete note and task reminder?' });
  const deleteNote = async (title: string) => {
    const card = cardRootByTitle(page, title);
    await card.hover();
    await card.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete note' }).click();
    await expect(question).toBeVisible();
  };
  // A click beside the question calls it off.
  await deleteNote('Keep my task');
  await page.mouse.click(40, 600);
  await expect(question).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Keep my task')).toBeVisible();

  await deleteNote('Keep my task');
  await question.getByRole('button', { name: 'Delete note only' }).click();
  await expect(cardRootByTitle(page, 'Keep my task')).toHaveCount(0);
  await deleteNote('Take my task');
  await question.getByRole('button', { name: 'Delete both' }).click();
  await expect(cardRootByTitle(page, 'Take my task')).toHaveCount(0);
  await expect.poll(() => tasksOf(email), { timeout: 20_000 }).toEqual(['Keep my task']);
});

test('a refusal at Google is explained and nothing is copied', async ({ context, page }) => {
  await setUp(context, page);
  fake.next = 'deny';
  const id = await createNote(context, { title: 'Refused', bodyHtml: '<p>no</p>' });
  await page.goto(`/?note=${id}`);
  await page.getByRole('dialog').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Copy to Google Docs' }).click();
  await expect(page.getByText("Google wasn't connected.")).toBeVisible();
  await expect(page).not.toHaveURL(/error=/);
  expect(fake.docs.some((d) => d.name === 'Refused')).toBe(false);
});

test('an instance without Google shows nothing new', async ({ context, page }) => {
  await signUpFreshUser(context, 'No Google');
  // The instance's own answer, minus Google.
  await page.route('**/api/meta', async (route) => {
    const res = await route.fetch();
    const meta = (await res.json()) as { oauth: Record<string, unknown> };
    await route.fulfill({ json: { ...meta, oauth: { ...meta.oauth, google: false } } });
  });
  const integrationCalls: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/integrations/google')) integrationCalls.push(r.url());
  });
  await createNote(context, { title: 'Plain note', bodyHtml: '<p>plain</p>' });
  await page.goto('/');

  const card = cardRootByTitle(page, 'Plain note');
  await card.hover();
  await card.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Version history' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Copy to Google Docs' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await card.hover();
  await card.getByRole('button', { name: 'Remind me' }).click();
  await expect(page.getByText('Your reminders are saved in OpenKeep')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByRole('menuitem', { name: 'Security' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Google', exact: true })).toHaveCount(0);
  expect(integrationCalls).toEqual([]);
});
