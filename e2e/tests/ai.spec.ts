import { AxeBuilder } from '@axe-core/playwright';
import type { FullNote, Label } from '@openkeep/shared';
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { settleAnimations } from './axe.js';
import { cardByTitle, enableExtras, openNoteCard, signUpFreshUser } from './helpers.js';

/**
 * OpenKeep's optional AI features against the stub provider (`e2e/stub-ai.mjs`,
 * which playwright.config.ts starts and points the API at). Keep web has none
 * of this for a regular account, so the first test is the parity one: with
 * extras off nothing of it exists, not even a request.
 */

const LONG_BODY =
  'The shower leaks behind the wall. Buy grout and new tiles, then call the plumber about ' +
  'the valve before the weekend. Ask about the sink too, and keep the receipts for the ' +
  'landlord, who pays half of the parts and all of the labour this time.';

async function enableAi(context: BrowserContext) {
  await enableExtras(context);
  const res = await context.request.patch('/api/settings', { data: { aiEnabled: true } });
  expect(res.ok(), `opting in failed: ${res.status()} ${await res.text()}`).toBeTruthy();
}

async function createNote(request: APIRequestContext, body: Record<string, unknown>) {
  const res = await request.post('/api/notes', { data: body });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as FullNote;
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  return page.getByRole('dialog');
}

/** The embedding job runs a second after a write; wait until a search by meaning sees it. */
async function waitForMeaning(request: APIRequestContext, q: string, title: string) {
  await expect
    .poll(
      async () => {
        const res = await request.get(`/api/search?q=${encodeURIComponent(q)}&semantic=true`);
        if (!res.ok()) return [];
        return ((await res.json()) as FullNote[]).map((n) => n.title);
      },
      { timeout: 20_000 },
    )
    .toContain(title);
}

test('with extras off there is no AI surface and no AI request', async ({ context, page }) => {
  await signUpFreshUser(context);
  await createNote(context.request, { title: 'Bathroom', bodyHtml: `<p>${LONG_BODY}</p>` });
  const aiRequests: string[] = [];
  page.on('request', (r) => {
    if (/\/api\/(ai\/|notes\/[^/]+\/(ai|label-suggestions))|semantic=true/.test(r.url())) {
      aiRequests.push(r.url());
    }
  });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Help me create a list' })).toHaveCount(0);

  await openNoteCard(page, 'Bathroom');
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'Version history' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Summarize note' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Suggest a title' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  const settings = await openSettings(page);
  await expect(settings.getByText('AI features')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto('/search?q=shower');
  await expect(cardByTitle(page, 'Bathroom')).toBeVisible();
  await expect(page.getByTestId('semantic-caption')).toHaveCount(0);
  expect(aiRequests).toEqual([]);
});

test('the opt-in names the provider host and switches the features on', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await enableExtras(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  // Extras alone: nothing until the account opts in.
  await expect(page.getByRole('button', { name: 'Help me create a list' })).toHaveCount(0);

  const settings = await openSettings(page);
  await expect(settings.getByText('AI features', { exact: true })).toBeVisible();
  await expect(
    settings.getByText(
      /sends note text, including the words read from their pictures and recordings, to 127\.0\.0\.1:\d+/,
    ),
  ).toBeVisible();
  const box = settings.getByRole('checkbox', { name: 'Use AI features' });
  await expect(box).not.toBeChecked();
  await settleAnimations(page);
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual(
    [],
  );
  await box.check();
  await expect(box).toBeChecked();
  await expect
    .poll(async () => (await (await context.request.get('/api/settings')).json()).aiEnabled)
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Help me create a list' })).toBeVisible();
});

test('search finds notes by meaning, fused with word matches', async ({ context, page }) => {
  await signUpFreshUser(context);
  await enableAi(context);
  await createNote(context.request, {
    title: 'Shower',
    bodyHtml: '<p>Buy grout and new tiles, call the plumber</p>',
  });
  await createNote(context.request, {
    title: 'Groceries',
    type: 'list',
    items: [{ text: 'milk' }, { text: 'eggs' }],
  });
  await waitForMeaning(context.request, 'bathroom renovation', 'Shower');

  await page.goto('/search?q=bathroom%20renovation');
  await expect(cardByTitle(page, 'Shower')).toBeVisible();
  await expect(page.getByTestId('semantic-caption')).toHaveText(
    'Includes notes that match by meaning',
  );
  await expect(cardByTitle(page, 'Groceries')).toHaveCount(0);
});

test('suggest a title and a summary: review, cancel, apply, undo', async ({ context, page }) => {
  await signUpFreshUser(context);
  await enableAi(context);
  const note = await createNote(context.request, { bodyHtml: `<p>${LONG_BODY}</p>` });
  const fetchNote = async () =>
    (await (await context.request.get(`/api/notes/${note.id}`)).json()) as FullNote;

  await page.goto(`/?note=${note.id}`);
  const editor = page.getByRole('dialog');
  const title = editor.getByLabel('Title', { exact: true });
  await expect(title).toHaveValue('');

  await editor.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Suggest a title' }).click();
  const review = page.getByTestId('ai-review');
  await expect(review.getByTestId('ai-review-text')).toHaveText('Bathroom renovation plan');
  await expect(review.getByText(/Written by AI \(127\.0\.0\.1:\d+\)/)).toBeVisible();
  await review.getByRole('button', { name: 'Use title' }).click();
  await expect(review).toHaveCount(0);
  await expect(title).toHaveValue('Bathroom renovation plan');
  await expect.poll(async () => (await fetchNote()).title).toBe('Bathroom renovation plan');

  // An ordinary edit: the editor's undo takes it back, and that saves too.
  await editor.getByRole('button', { name: 'Undo' }).click();
  await expect(title).toHaveValue('');
  await expect.poll(async () => (await fetchNote()).title).toBe('');

  // Cancel writes nothing.
  await editor.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Summarize note' }).click();
  await expect(review.getByTestId('ai-review-text')).toContainText('plumber visit');
  await review.getByRole('button', { name: 'Cancel' }).click();
  await expect(review).toHaveCount(0);
  expect((await fetchNote()).bodyHtml).not.toContain('plumber visit');

  await editor.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Summarize note' }).click();
  await review.getByRole('button', { name: 'Add to note' }).click();
  await expect(editor.locator('.note-editor p').first()).toHaveText(
    'New tiles, grout and a plumber visit for the shower.',
  );
  await expect
    .poll(async () => (await fetchNote()).bodyHtml)
    .toMatch(/^<p>New tiles, grout and a plumber visit for the shower\.<\/p>/);

  // Version history saw the edit like any other.
  const versions = await context.request.get(`/api/notes/${note.id}/versions`);
  expect(versions.ok()).toBeTruthy();
});

test('a provider failure is said plainly and can be retried', async ({ context, page }) => {
  await signUpFreshUser(context);
  await enableAi(context);
  // The stub answers 503 to anything that says "fail".
  const note = await createNote(context.request, {
    bodyHtml: `<p>Please fail. ${LONG_BODY}</p>`,
  });
  await page.goto(`/?note=${note.id}`);
  const editor = page.getByRole('dialog');
  await editor.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Summarize note' }).click();
  const review = page.getByTestId('ai-review');
  await expect(review.getByRole('alert')).toHaveText(
    "The AI provider isn't answering. Try again later.",
    { timeout: 15_000 },
  );
  await expect(review.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(review.getByRole('button', { name: 'Add to note' })).toHaveCount(0);
});

test('an unlabelled note gets label chips: accept one, dismiss the rest', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await enableAi(context);
  const make = async (name: string) =>
    (await (await context.request.post('/api/labels', { data: { name } })).json()) as Label;
  const home = await make('Home');
  const food = await make('Food');
  for (const [title, body, label] of [
    ['Sink', 'plumber and toilet', home],
    ['Tiles', 'grout for the bath', home],
    ['Market', 'cheese and bread', food],
  ] as const) {
    const n = await createNote(context.request, { title, bodyHtml: `<p>${body}</p>` });
    await context.request.put(`/api/notes/${n.id}/labels/${label.id}`);
  }
  const fresh = await createNote(context.request, {
    title: 'Leak',
    bodyHtml: '<p>the shower and the sink are dripping</p>',
  });
  // The labelled notes are embedded by the background job.
  await expect
    .poll(
      async () =>
        (await (await context.request.get(`/api/notes/${fresh.id}/label-suggestions`)).json())
          .length,
      { timeout: 20_000 },
    )
    .toBeGreaterThan(0);

  await page.goto(`/?note=${fresh.id}`);
  const editor = page.getByRole('dialog');
  const chips = editor.getByRole('group', { name: 'Suggested labels' });
  await expect(chips.getByRole('button', { name: 'Add label Home' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(chips.getByRole('button', { name: 'Add label Food' })).toHaveCount(0);
  await chips.getByRole('button', { name: 'Add label Home' }).click();
  await expect(chips).toHaveCount(0);
  await expect
    .poll(
      async () =>
        ((await (await context.request.get(`/api/notes/${fresh.id}`)).json()) as FullNote).labelIds,
    )
    .toEqual([home.id]);
  await editor.getByRole('button', { name: 'Close' }).click();
  await expect(editor).toHaveCount(0);

  const other = await createNote(context.request, {
    title: 'Drain',
    bodyHtml: '<p>the bath drain and the plumber again</p>',
  });
  await page.goto(`/?note=${other.id}`);
  const otherChips = page.getByRole('dialog').getByRole('group', { name: 'Suggested labels' });
  await expect(otherChips).toBeVisible({ timeout: 15_000 });
  await otherChips.getByRole('button', { name: 'Dismiss suggestions' }).click();
  await expect(otherChips).toHaveCount(0);
});

test('help me create a list: generate, review, edit, keep, reopen; discard; failure', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await enableAi(context);
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  await page.getByRole('button', { name: 'Help me create a list' }).click();
  const prompt = page.getByLabel("What's the list for?");
  await expect(prompt).toBeFocused();
  await prompt.fill('a weekend at the beach');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Drafted by AI. Edit it, then close to keep it.')).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Beach weekend');
  const items = page.locator('main').getByRole('textbox', { name: 'List item' });
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveText('Sunscreen');
  await items.nth(1).fill('Beach towels');
  await page.locator('main').getByRole('button', { name: 'Close' }).click();

  await expect(cardByTitle(page, 'Beach weekend')).toBeVisible();
  await openNoteCard(page, 'Beach weekend');
  const editor = page.getByRole('dialog');
  await expect(editor.getByText('Beach towels')).toBeVisible();
  await expect(editor.getByText('Swimsuit')).toBeVisible();
  await editor.getByRole('button', { name: 'Close' }).click();
  await expect(editor).toHaveCount(0);

  // Discard throws the draft away: no second note.
  await page.getByRole('button', { name: 'Help me create a list' }).click();
  await page.getByLabel("What's the list for?").fill('another beach weekend');
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await expect
    .poll(
      async () =>
        ((await (await context.request.get('/api/notes')).json()) as FullNote[]).filter(
          (n) => n.title === 'Beach weekend',
        ).length,
    )
    .toBe(1);

  // The provider failing leaves the request in place, with the reason.
  await page.getByRole('button', { name: 'Help me create a list' }).click();
  await page.getByLabel("What's the list for?").fill('this will fail');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    "The AI provider isn't answering. Try again later.",
    { timeout: 15_000 },
  );
  await expect(page.getByLabel("What's the list for?")).toHaveValue('this will fail');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('Take a note…')).toBeVisible();
});

test('on the phone layout the list help opens from the create button as a new list', async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await signUpFreshUser(context);
  await enableAi(context);
  await page.goto('/');
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByRole('button', { name: 'Help me create a list' }).click();
  await page.getByLabel("What's the list for?").fill('a weekend at the beach');
  await page.getByRole('button', { name: 'Create' }).click();
  const editor = page.getByRole('dialog');
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('Beach weekend');
  await expect(editor.getByText('Sunscreen')).toBeVisible();
  await expect
    .poll(async () =>
      ((await (await context.request.get('/api/notes')).json()) as FullNote[]).map(
        (n) => `${n.title}:${n.items.length}`,
      ),
    )
    .toEqual(['Beach weekend:3']);
});
