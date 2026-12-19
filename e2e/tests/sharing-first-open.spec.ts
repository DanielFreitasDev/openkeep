import { randomUUID } from 'node:crypto';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * SHARE-02 and SHARE-06, measured on keep.google.com with two accounts on
 * 2026-12-19. A note just shared with someone wears a dark "Shared from" band
 * on their board, and opening it asks first: "This note has been shared with
 * you". Their colour and pin stay theirs. A collaborator removed later who
 * opens the note's address sees the board, with no "Request access".
 */

async function signUpCollaborator(ctx: BrowserContext): Promise<string> {
  const email = `e2e-share-${randomUUID().slice(0, 10)}@example.com`;
  const res = await ctx.request.post('/api/auth/sign-up/email', {
    data: { email, password: 'password-123', name: 'Friend' },
    headers: {
      'x-forwarded-for': `10.9.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });
  expect(res.ok()).toBeTruthy();
  return email;
}

async function sharedPair(browser: Browser, title: string, locale = 'en-US') {
  const ownerCtx = await browser.newContext({ locale: 'en-US' });
  const friendCtx = await browser.newContext({ locale });
  const ownerEmail = await signUpFreshUser(ownerCtx, 'Owner');
  const friendEmail = await signUpCollaborator(friendCtx);
  const id = randomUUID();
  const created = await ownerCtx.request.post('/api/notes', {
    data: { id, type: 'text', title, bodyHtml: '<p>shared words</p>' },
  });
  expect(created.ok()).toBeTruthy();
  const shared = await ownerCtx.request.post(`/api/notes/${id}/collaborators`, {
    data: { email: friendEmail },
  });
  expect(shared.status()).toBe(201);
  const owner = await ownerCtx.newPage();
  const friend = await friendCtx.newPage();
  return { ownerCtx, friendCtx, owner, friend, ownerEmail, friendEmail, id };
}

const band = (page: Page, title: string) =>
  cardRootByTitle(page, title).locator('[data-shared-from]');

test('a note just shared: the "Shared from" band, Keep’s question, × keeps it waiting, "Open note" accepts', async ({
  browser,
}) => {
  const { ownerCtx, friendCtx, owner, friend, ownerEmail } = await sharedPair(browser, 'Trip plan');
  await friend.goto('/');
  await expect(cardByTitle(friend, 'Trip plan')).toBeVisible();

  // The band: "Shared from", the owner's address in bold, the time.
  await expect(band(friend, 'Trip plan')).toContainText('Shared from');
  await expect(band(friend, 'Trip plan').locator('.font-bold')).toHaveText(ownerEmail);
  await expect(band(friend, 'Trip plan')).toContainText(/\d{1,2}:\d{2}/);
  // Read out with the card, which keeps the note's own name.
  await expect(cardByTitle(friend, 'Trip plan')).toHaveAccessibleDescription(
    new RegExp(`^Shared from ${ownerEmail.replace(/[.]/g, '\\.')}, `),
  );

  // The owner's own card has no band.
  await owner.goto('/');
  await expect(cardByTitle(owner, 'Trip plan')).toBeVisible();
  await expect(band(owner, 'Trip plan')).toHaveCount(0);

  // Opening asks first, with Keep's exact words.
  await cardByTitle(friend, 'Trip plan').click();
  const question = friend.getByRole('alertdialog', { name: 'This note has been shared with you' });
  await expect(question).toBeVisible();
  await expect(question).toContainText(
    `The owner of this note is ${ownerEmail}. You should only open notes from someone you trust. How would you like to proceed?`,
  );
  await expect(question.getByRole('button', { name: 'Delete note' })).toBeVisible();
  await expect(question.getByRole('button', { name: 'Open note' })).toBeVisible();
  await expect(friend.getByRole('dialog', { name: /Trip plan/ })).toHaveCount(0);

  // × ("Cancel") leaves it waiting.
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  await expect(band(friend, 'Trip plan')).toBeVisible();

  // "Open note" opens it, and the band is gone for good (after a reload too).
  await cardByTitle(friend, 'Trip plan').click();
  await question.getByRole('button', { name: 'Open note' }).click();
  const editor = friend.getByRole('dialog');
  await expect(editor.getByLabel('Title')).toHaveValue('Trip plan');
  await friend.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(band(friend, 'Trip plan')).toHaveCount(0);
  await friend.reload();
  await expect(cardByTitle(friend, 'Trip plan')).toBeVisible();
  await expect(band(friend, 'Trip plan')).toHaveCount(0);

  await ownerCtx.close();
  await friendCtx.close();
});

test('"Delete note" takes the note off the collaborator’s board only', async ({ browser }) => {
  const { ownerCtx, friendCtx, owner, friend } = await sharedPair(browser, 'Not for me');
  await friend.goto('/');
  await cardByTitle(friend, 'Not for me').click();
  await friend
    .getByRole('alertdialog', { name: 'This note has been shared with you' })
    .getByRole('button', { name: 'Delete note' })
    .click();
  await expect(cardByTitle(friend, 'Not for me')).toHaveCount(0);
  await friend.reload();
  await expect(friend.getByLabel('Take a note…')).toBeVisible();
  await expect(cardByTitle(friend, 'Not for me')).toHaveCount(0);

  // The owner keeps the note, now shared with nobody.
  await owner.goto('/');
  await expect(cardRootByTitle(owner, 'Not for me')).toContainText('shared words');
  await ownerCtx.close();
  await friendCtx.close();
});

test('a #NOTE link to a note waiting for its answer asks the same question', async ({
  browser,
}) => {
  const { ownerCtx, friendCtx, friend, id } = await sharedPair(browser, 'Linked');
  await friend.goto(`/#NOTE/${id}`);
  await expect(
    friend.getByRole('alertdialog', { name: 'This note has been shared with you' }),
  ).toBeVisible();
  await expect(friend.getByRole('dialog', { name: /Linked/ })).toHaveCount(0);
  await ownerCtx.close();
  await friendCtx.close();
});

test('pt-BR: "Compartilhada por" and Keep’s Portuguese question', async ({ browser }) => {
  const { ownerCtx, friendCtx, friend, ownerEmail } = await sharedPair(browser, 'Plano', 'pt-BR');
  await friend.goto('/');
  await expect(band(friend, 'Plano')).toContainText('Compartilhada por');
  await cardByTitle(friend, 'Plano').click();
  const question = friend.getByRole('alertdialog', {
    name: 'Esta nota foi compartilhada com você',
  });
  await expect(question).toContainText(
    `A nota pertence a ${ownerEmail}. Só abra notas de pessoas confiáveis. O que você quer fazer?`,
  );
  await expect(question.getByRole('button', { name: 'Excluir nota' })).toBeVisible();
  await expect(question.getByRole('button', { name: 'Abrir nota' })).toBeVisible();
  await expect(question.getByRole('button', { name: 'Cancelar' })).toBeVisible();
  await ownerCtx.close();
  await friendCtx.close();
});

test('per person: the collaborator’s colour and pin never reach the owner', async ({ browser }) => {
  const { ownerCtx, friendCtx, owner, friend, id } = await sharedPair(browser, 'Mine and yours');
  await friendCtx.request.patch(`/api/notes/${id}/state`, {
    data: { pendingShareAt: null, color: 'coral', pinned: true },
  });
  await friend.goto('/');
  await owner.goto('/');
  await expect(cardRootByTitle(friend, 'Mine and yours').locator('> div').first()).toHaveCSS(
    'background-color',
    'rgb(250, 175, 168)',
  );
  await expect(
    cardRootByTitle(owner, 'Mine and yours').locator('[data-note-color]').first(),
  ).toHaveAttribute('data-note-color', 'default');
  await expect(
    cardRootByTitle(owner, 'Mine and yours').getByRole('button', { name: 'Pin', exact: true }),
  ).toBeAttached();
  await ownerCtx.close();
  await friendCtx.close();
});

test('SHARE-06: a removed collaborator opening the note’s address sees the board, no "Request access"', async ({
  browser,
}) => {
  const { ownerCtx, friendCtx, friend, id } = await sharedPair(browser, 'Withdrawn');
  const friendId = (
    (await (await ownerCtx.request.get(`/api/notes/${id}/collaborators`)).json()) as {
      userId: string;
      role: string;
    }[]
  ).find((c) => c.role !== 'owner')!.userId;
  expect(
    (await ownerCtx.request.delete(`/api/notes/${id}/collaborators/${friendId}`)).status(),
  ).toBe(204);

  await friend.goto(`/#NOTE/${id}`);
  await expect(friend.getByLabel('Take a note…')).toBeVisible();
  // Keep web keeps the address as typed and shows the board: no alert, no editor.
  await expect(friend.getByRole('dialog')).toHaveCount(0);
  await expect(friend.getByRole('alertdialog')).toHaveCount(0);
  await expect(friend.getByText(/request access/i)).toHaveCount(0);
  await expect(cardByTitle(friend, 'Withdrawn')).toHaveCount(0);
  await friend.waitForTimeout(1000);
  expect(await friend.evaluate<string>('location.hash')).toBe(`#NOTE/${id}`);
  await ownerCtx.close();
  await friendCtx.close();
});
