import { expect, test } from '@playwright/test';
import { cardByTitle, signUpFreshUser } from './helpers.js';

/**
 * The Portuguese wording follows Keep's pt-BR interface, where an action
 * reads as a verb even when a page shares its noun.
 */
test.use({ locale: 'pt-BR' });

test('the editor archives with “Arquivar”, Keep’s verb, not the page’s “Arquivo”', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  const res = await context.request.post('/api/notes', {
    data: { type: 'text', title: 'Nota em português', bodyHtml: '<p>x</p>' },
  });
  expect(res.ok()).toBeTruthy();
  await page.goto('/');
  await cardByTitle(page, 'Nota em português').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Arquivar', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Arquivo', exact: true })).toHaveCount(0);
});
