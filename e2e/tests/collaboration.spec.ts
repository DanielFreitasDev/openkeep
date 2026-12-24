import { randomUUID } from 'node:crypto';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  composeNote,
  enableExtras,
  openSharedNote,
  signUpFreshUser,
} from './helpers.js';

/** Two-browser-context collaboration: WS propagation + per-user isolation. */
test('sharing: live content sync between two users; per-user color isolation', async ({
  browser,
}) => {
  const ownerCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const collabCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const owner: Page = await ownerCtx.newPage();
  const collab: Page = await collabCtx.newPage();

  await signUpFreshUser(ownerCtx, 'Owner');
  const collabEmail = `e2e-collab-${randomUUID().slice(0, 10)}@example.com`;
  await collabCtx.request.post('/api/auth/sign-up/email', {
    data: { email: collabEmail, password: 'password-123', name: 'Collab' },
    headers: {
      'x-forwarded-for': `10.7.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });

  await owner.goto('/');
  await collab.goto('/');
  await expect(owner.getByLabel('Take a note…')).toBeVisible();
  await expect(collab.getByLabel('Take a note…')).toBeVisible();

  // Owner creates + shares, Keep's way: Enter lines the person up, Save sends.
  await composeNote(owner, { title: 'Team plan', body: 'draft v1' });
  await cardRootByTitle(owner, 'Team plan').hover();
  await cardRootByTitle(owner, 'Team plan').getByRole('button', { name: 'Collaborator' }).click();
  await owner.getByLabel('Person or email to share with').fill(collabEmail);
  await owner.getByLabel('Person or email to share with').press('Enter');
  await expect(owner.getByText(collabEmail, { exact: true })).toBeVisible();
  await owner.getByRole('button', { name: 'Save', exact: true }).click();
  // Its people came with the note, which is open now.
  const ownerEditor = owner.getByRole('dialog', { name: 'Team plan' });
  await expect(ownerEditor.locator('.tiptap')).toBeVisible();

  // Collaborator receives the note over WS without reloading.
  await expect(cardByTitle(collab, 'Team plan')).toBeVisible({ timeout: 5000 });

  // Collaborator opens the editor and leaves it open: remote non-dirty fields
  // must merge live into the open editor (title + body).
  await openSharedNote(collab, 'Team plan');
  const collabEditor = collab.getByRole('dialog');
  await expect(collabEditor).toBeVisible();

  // Owner edits content in the editor → collaborator card updates live.
  await ownerEditor.getByLabel('Title').fill('Team plan v2');
  const ownerText = owner.getByRole('dialog').locator('.tiptap');
  await ownerText.click();
  await ownerText.pressSequentially(' plus live edits');
  await owner.waitForTimeout(800); // autosave debounce
  await owner.keyboard.press('Escape');

  // The collaborator's OPEN editor shows both merged fields…
  await expect(collabEditor.getByLabel('Title')).toHaveValue('Team plan v2', { timeout: 5000 });
  await expect(collabEditor.getByText('plus live edits')).toBeVisible({ timeout: 5000 });
  // …and what someone else wrote is not the reader's to undo.
  await expect(collabEditor.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await collab.keyboard.press('Escape');
  // The editor morphs back onto its card — wait it out before reading the card.
  await expect(collabEditor).toHaveCount(0);

  // …and so does the card.
  await expect(collab.getByText('plus live edits')).toBeVisible({ timeout: 5000 });

  // Collaborator sets THEIR color — the owner's card must stay default.
  await cardRootByTitle(collab, 'Team plan v2').hover();
  await cardRootByTitle(collab, 'Team plan v2')
    .getByRole('button', { name: 'Background options' })
    .click();
  await collab.getByRole('radio', { name: 'Coral' }).click();
  await collab.keyboard.press('Escape');

  const collabCard = cardRootByTitle(collab, 'Team plan v2').locator('> div').first();
  await expect(collabCard).toHaveCSS('background-color', 'rgb(250, 175, 168)');

  await collab.waitForTimeout(600); // give any (wrong) event time to arrive
  const ownerCard = cardRootByTitle(owner, 'Team plan v2').locator('> div').first();
  await expect(ownerCard).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  // Shared avatars visible on the owner card.
  await expect(cardRootByTitle(owner, 'Team plan v2').getByLabel('Shared with')).toBeVisible();

  await ownerCtx.close();
  await collabCtx.close();
});

/**
 * Keep's Collaborators change nothing until Save: Cancel drops the people
 * lined up, and gives the note back.
 */
test('Collaborators: Cancel drops the people lined up and returns to the note', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context, 'Owner');
  await page.goto('/');
  await composeNote(page, { title: 'Quiet plan', body: 'just me' });
  await cardByTitle(page, 'Quiet plan').click();
  const editor = page.getByRole('dialog', { name: 'Quiet plan' });
  await editor.getByRole('button', { name: 'Collaborator' }).click();

  const field = page.getByLabel('Person or email to share with');
  await field.fill('nobody-yet@example.com');
  await field.press('Enter');
  await expect(page.getByText('nobody-yet@example.com', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Back on the note, shared with no one.
  await expect(editor.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  const sharedWith = async () => {
    const notes = (await (await context.request.get('/api/notes')).json()) as {
      title: string;
      collaborators: { email: string }[];
    }[];
    return notes.find((n) => n.title === 'Quiet plan')?.collaborators.map((c) => c.email);
  };
  await expect.poll(sharedWith).toBeTruthy();
  expect(await sharedWith()).not.toContain('nobody-yet@example.com');
  await editor.getByRole('button', { name: 'Collaborator' }).click();
  await expect(page.getByText('nobody-yet@example.com', { exact: true })).toHaveCount(0);
});

/** Nothing leaves the dialog wrong or unasked (MATRIX SHARE-07). */
test('Collaborators: what is wrong with an address, and the question before changes are dropped', async ({
  context,
  page,
}) => {
  const me = await signUpFreshUser(context, 'Owner');
  await page.goto('/');
  await composeNote(page, { title: 'Quiet plan', body: 'just me' });
  await cardByTitle(page, 'Quiet plan').click();
  const editor = page.getByRole('dialog', { name: 'Quiet plan' });
  await editor.getByRole('button', { name: 'Collaborator' }).click();

  const dialog = page.getByRole('dialog', { name: 'Collaborators' });
  const field = dialog.getByRole('textbox', { name: 'Person or email to share with' });
  const check = dialog.getByRole('button', { name: 'Add collaborator' });
  await expect(field).toBeFocused();
  await expect(check).toHaveCount(0);
  await page.keyboard.type(`${me},`);
  await expect(dialog.getByRole('listitem').getByText('This email already exists')).toBeVisible();
  // The address stays, picked out: typing goes over it.
  await page.keyboard.type('nobody');
  await check.click();
  await expect(dialog.getByRole('listitem').getByText('This email isn’t valid')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  const wrong = page.getByRole('alertdialog', { name: 'This email isn’t valid' });
  await expect(wrong.getByRole('button')).toHaveText(['OK']);
  await wrong.getByRole('button', { name: 'OK' }).click();
  await expect(wrong).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await field.fill('nobody-yet@example.com');
  await check.click();
  await expect(field).toBeFocused();
  await expect(dialog.getByTestId('dialog-announcer')).toHaveText('Added nobody-yet@example.com');
  await page.keyboard.press('Escape');
  const question = page.getByRole('alertdialog', { name: /^Discard changes\?/ });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(dialog.getByText('nobody-yet@example.com', { exact: true })).toBeVisible();
  // A click beside the dialog asks the same.
  await page.mouse.click(5, 400);
  await question.getByRole('button', { name: 'Discard' }).click();
  // The note goes with them.
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Someone without an account here cannot be added: the note says who.
  const card = cardRootByTitle(page, 'Quiet plan');
  await card.hover();
  await card.getByRole('button', { name: 'Collaborator' }).click();
  await field.fill('nobody-yet@example.com');
  await page.keyboard.press('Control+Enter');
  await expect(editor.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await expect(page.locator('[data-snackbars]')).toContainText(
    'No account on this instance: nobody-yet@example.com',
  );
});

/** As on Keep, whoever can edit a note can share it on (MATRIX SHARE-07). */
test('a collaborator invites and removes people, but not the owner', async ({ browser }) => {
  const contexts = await Promise.all(
    ['Olga', 'Ana', 'Bia'].map(async (name) => {
      const context = await browser.newContext({ locale: 'en-US' });
      return { context, email: await signUpFreshUser(context, name) };
    }),
  );
  const [olga, ana, bia] = contexts as [
    (typeof contexts)[number],
    (typeof contexts)[number],
    (typeof contexts)[number],
  ];
  const created = await olga.context.request.post('/api/notes', {
    data: { title: 'Trip of three', bodyHtml: '<p>x</p>' },
  });
  const { id } = (await created.json()) as { id: string };
  const invited = await olga.context.request.post(`/api/notes/${id}/collaborators`, {
    data: { email: ana.email },
  });
  expect(invited.ok()).toBe(true);

  const page = await ana.context.newPage();
  const friend = await bia.context.newPage();
  await friend.goto('/');
  await page.goto('/');
  await openSharedNote(page, 'Trip of three');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const dialog = page.getByRole('dialog', { name: 'Collaborators' });
  const open = async () => {
    await cardRootByTitle(page, 'Trip of three').hover();
    await cardRootByTitle(page, 'Trip of three')
      .getByRole('button', { name: 'Collaborator' })
      .click();
    await expect(dialog.getByRole('button', { name: `Delete ${ana.email}` })).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Delete ${olga.email}` })).toHaveCount(0);
  };
  await open();
  await page.keyboard.type(bia.email);
  // Save gives the note back, still open.
  const save = async () => {
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog', { name: 'Trip of three' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await save();
  await expect(cardByTitle(friend, 'Trip of three')).toBeVisible();

  await open();
  await dialog.getByRole('button', { name: `Delete ${bia.email}` }).click();
  await save();
  await expect(cardByTitle(friend, 'Trip of three')).toHaveCount(0);

  // Taking oneself off is asked first.
  await open();
  await dialog.getByRole('button', { name: `Delete ${ana.email}` }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'This note will no longer be shared with you.' })
    .getByRole('button', { name: 'OK' })
    .click();
  await expect(cardByTitle(page, 'Trip of three')).toHaveCount(0);
  for (const { context } of contexts) await context.close();
});

test('sharing turned off in Settings: the button says so and can turn it on', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context, 'Owner');
  await context.request.patch('/api/settings', { data: { sharingEnabled: false } });
  await page.goto('/');
  await composeNote(page, { title: 'Mine alone', body: 'x' });
  const card = cardRootByTitle(page, 'Mine alone');
  await card.hover();
  const button = card.getByRole('button', { name: 'Collaborator' });
  await expect(button).toHaveCSS('opacity', '0.25');
  await button.click({ force: true });
  const notice = page.locator('[data-snackbars]');
  await expect(notice).toContainText("Can't share because sharing is turned off.");
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await notice.getByRole('button', { name: 'Turn on sharing' }).click();
  await card.hover();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole('dialog', { name: 'Collaborators' })).toBeVisible();
});

/**
 * View-only sharing: the level Keep never had. The viewer's own board state
 * (colour) has to keep working while the shared content is frozen — that split
 * is the whole design, so both halves are asserted on the same note.
 */
test('view-only: shared content is frozen, own board state is not, promotion unfreezes', async ({
  browser,
}) => {
  const ownerCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const viewerCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const owner: Page = await ownerCtx.newPage();
  const viewer: Page = await viewerCtx.newPage();

  await signUpFreshUser(ownerCtx, 'Owner');
  // Permission levels are an OpenKeep extra (Keep's collaborators can all edit).
  await enableExtras(ownerCtx);
  const viewerEmail = `e2e-viewer-${randomUUID().slice(0, 10)}@example.com`;
  await viewerCtx.request.post('/api/auth/sign-up/email', {
    data: { email: viewerEmail, password: 'password-123', name: 'Viewer' },
    headers: {
      'x-forwarded-for': `10.8.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });

  await owner.goto('/');
  await viewer.goto('/');
  await expect(owner.getByLabel('Take a note…')).toBeVisible();
  await expect(viewer.getByLabel('Take a note…')).toBeVisible();

  await composeNote(owner, { title: 'Read only plan', body: 'do not touch' });
  await cardRootByTitle(owner, 'Read only plan').hover();
  await cardRootByTitle(owner, 'Read only plan')
    .getByRole('button', { name: 'Collaborator' })
    .click();
  await owner.getByLabel('Person or email to share with').fill(viewerEmail);
  await owner.getByRole('combobox', { name: 'Permission', exact: true }).click();
  await owner.getByRole('option', { name: 'Can view' }).click();
  await owner.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(owner.getByText(viewerEmail)).toBeVisible();
  await owner.getByRole('button', { name: 'Done' }).click();

  await expect(cardByTitle(viewer, 'Read only plan')).toBeVisible({ timeout: 5000 });

  // The editor opens read-only: the title cannot be typed into and the
  // formatting affordances are gone, replaced by the "View only" line.
  await openSharedNote(viewer, 'Read only plan');
  const viewerEditor = viewer.getByRole('dialog');
  // The badge exists twice — the mobile top bar and the desktop bottom bar,
  // each hidden by a breakpoint — so this asserts the one this viewport shows.
  await expect(viewerEditor.getByText('View only').filter({ visible: true })).toBeVisible();
  await expect(viewerEditor.getByLabel('Title')).toHaveAttribute('readonly', '');
  await expect(viewerEditor.getByRole('button', { name: 'Formatting options' })).toHaveCount(0);
  await expect(viewerEditor.locator('.tiptap[contenteditable="false"]')).toBeVisible();

  await viewer.keyboard.press('Escape');
  await expect(viewerEditor).toHaveCount(0);

  // Their own board state is untouched by the permission: colour still theirs.
  await cardRootByTitle(viewer, 'Read only plan').hover();
  await cardRootByTitle(viewer, 'Read only plan')
    .getByRole('button', { name: 'Background options' })
    .click();
  await viewer.getByRole('radio', { name: 'Coral' }).click();
  await viewer.keyboard.press('Escape');
  await expect(cardRootByTitle(viewer, 'Read only plan').locator('> div').first()).toHaveCSS(
    'background-color',
    'rgb(250, 175, 168)',
  );

  // Owner promotes them to editor; the change reaches the other browser over
  // the socket, and the same editor now takes typing.
  await cardRootByTitle(owner, 'Read only plan').hover();
  await cardRootByTitle(owner, 'Read only plan')
    .getByRole('button', { name: 'Collaborator' })
    .click();
  await owner.getByRole('combobox', { name: 'Permission for Viewer' }).click();
  await owner.getByRole('option', { name: 'Can edit' }).click();
  await owner.getByRole('button', { name: 'Done' }).click();

  await cardByTitle(viewer, 'Read only plan').click();
  await expect(viewerEditor.getByLabel('Title')).not.toHaveAttribute('readonly', '', {
    timeout: 5000,
  });
  await viewerEditor.getByLabel('Title').fill('Read only plan edited');
  await viewer.waitForTimeout(800); // autosave debounce
  await viewer.keyboard.press('Escape');

  await expect(cardByTitle(owner, 'Read only plan edited')).toBeVisible({ timeout: 5000 });

  await ownerCtx.close();
  await viewerCtx.close();
});
