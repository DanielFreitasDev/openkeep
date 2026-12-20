import { randomUUID } from 'node:crypto';
import type { BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * Keep's Trash selects notes like the board does (observed on keep.google.com,
 * 2026-12-19): each trashed card has its select mark, and the selection bar
 * offers × "Clear selection", the count, "Delete forever" and "Restore".
 */

async function trashed(context: BrowserContext, title: string): Promise<string> {
  const id = randomUUID();
  const res = await context.request.post('/api/notes', {
    data: { id, type: 'text', title, bodyHtml: '<p>gone</p>' },
  });
  expect(res.ok()).toBeTruthy();
  expect((await context.request.post(`/api/notes/${id}/trash`)).ok()).toBeTruthy();
  return id;
}

const serverNote = async (context: BrowserContext, id: string) => {
  const res = await context.request.get(`/api/notes/${id}`);
  return res.ok() ? ((await res.json()) as { trashedAt: string | null }) : null;
};

test.beforeEach(async ({ context }) => {
  await signUpFreshUser(context);
});

test('select trashed notes by their mark and with x, then restore them all', async ({
  context,
  page,
}) => {
  const a = await trashed(context, 'Trash alpha');
  const b = await trashed(context, 'Trash beta');
  await trashed(context, 'Trash gamma');
  await page.goto('/#trash');

  const alpha = cardRootByTitle(page, 'Trash alpha');
  await alpha.hover();
  await alpha.getByRole('button', { name: 'Select trashed note' }).click();
  const bar = page.getByTestId('selection-bar');
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Clear selection' })).toBeVisible();
  await expect(bar).toContainText('1 selected');
  await expect(bar.getByRole('button', { name: 'Delete forever' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Restore' })).toBeVisible();
  // The board's actions are not offered for trashed notes.
  await expect(bar.getByRole('button', { name: 'Archive' })).toHaveCount(0);

  // The keyboard adds another one: j walks the Trash's cards, x selects.
  const beta = cardByTitle(page, 'Trash beta');
  const betaFocused = () => beta.evaluate((el) => el.ownerDocument.activeElement === el);
  for (let i = 0; i < 3 && !(await betaFocused()); i++) {
    await page.keyboard.press('j');
  }
  await expect(beta).toBeFocused();
  await page.keyboard.press('x');
  await expect(bar).toContainText('2 selected');

  await bar.getByRole('button', { name: 'Restore' }).click();
  await expect(bar).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Trash alpha')).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Trash gamma')).toBeVisible();
  await expect.poll(async () => (await serverNote(context, a))?.trashedAt).toBeNull();
  await expect.poll(async () => (await serverNote(context, b))?.trashedAt).toBeNull();
});

test('Delete forever asks first, then removes every selected note', async ({ context, page }) => {
  const a = await trashed(context, 'Forever alpha');
  const b = await trashed(context, 'Forever beta');
  await page.goto('/#trash');
  await expect(cardRootByTitle(page, 'Forever alpha')).toBeVisible();

  // Ctrl+A takes the whole view, as on the board.
  await page.getByRole('button', { name: 'Refresh' }).focus();
  await page.keyboard.press('Control+a');
  const bar = page.getByTestId('selection-bar');
  await expect(bar).toContainText('2 selected');

  await bar.getByRole('button', { name: 'Delete forever' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText("Delete 2 notes forever? This can't be undone.");
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(cardRootByTitle(page, 'Forever alpha')).toBeVisible();
  expect(await serverNote(context, a)).not.toBeNull();

  await bar.getByRole('button', { name: 'Delete forever' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click();
  await expect(bar).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Forever alpha')).toHaveCount(0);
  await expect(cardRootByTitle(page, 'Forever beta')).toHaveCount(0);
  await expect.poll(() => serverNote(context, a)).toBeNull();
  await expect.poll(() => serverNote(context, b)).toBeNull();
});

test.describe('in Portuguese', () => {
  test.use({ locale: 'pt-BR' });

  test("Keep's words: the mark, the count and the two actions", async ({ context, page }) => {
    await trashed(context, 'Lixo um');
    await page.goto('/#trash');
    const card = cardRootByTitle(page, 'Lixo um');
    await card.hover();
    await card.getByRole('button', { name: 'Selecionar nota na lixeira', exact: true }).click();
    const bar = page.getByTestId('selection-bar');
    await expect(bar.getByRole('button', { name: 'Limpar seleção', exact: true })).toBeVisible();
    await expect(bar).toContainText('1 nota selecionada');
    await expect(
      bar.getByRole('button', { name: 'Excluir definitivamente', exact: true }),
    ).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Restaurar', exact: true })).toBeVisible();
  });
});
