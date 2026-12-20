import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { enableExtras, signUpFreshUser } from './helpers.js';

/**
 * Keep's word search (audit item #25): one section of the matching notes,
 * pinned ones in line rather than set apart, ordered by last edit, newest
 * first; then the archived matches under the board's own caption, in the same
 * order. The trash is not searched.
 */

/** Cards and section captions in document order: a caption reads `# <text>`. */
async function resultsOrder(page: Page): Promise<string[]> {
  return page.locator('main').evaluate((main) =>
    [...main.querySelectorAll('[data-note-id], h2')].flatMap((el) => {
      if (el.tagName === 'H2') {
        // Only a grid's own caption, the one that sits right above its cards.
        return el.nextElementSibling?.hasAttribute('data-masonry')
          ? [`# ${el.textContent ?? ''}`]
          : [];
      }
      return [el.querySelector('[data-card-open]')?.getAttribute('aria-label') ?? ''];
    }),
  );
}

/**
 * Notes whose creation, board and edit orders all disagree, so only "last
 * edit, newest first" produces the expected list. Each write is awaited, so
 * the server stamps them in this order.
 */
async function seed(context: BrowserContext) {
  const post = async (title: string) => {
    const res = await context.request.post('/api/notes', {
      data: { type: 'text', title, bodyHtml: '<p>okpx</p>' },
    });
    expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
    return ((await res.json()) as { id: string }).id;
  };
  const state = async (id: string, data: Record<string, unknown>) =>
    expect((await context.request.patch(`/api/notes/${id}/state`, { data })).ok()).toBeTruthy();

  await state(await post('Okpx old archive'), { archived: true });
  const alpha = await post('Okpx alpha');
  await post('Okpx beta');
  await state(await post('Okpx pinned'), { pinned: true });
  await post('Okpx gamma');
  await state(await post('Okpx new archive'), { archived: true });
  const trashed = await post('Okpx trashed');
  expect((await context.request.post(`/api/notes/${trashed}/trash`)).ok()).toBeTruthy();
  // Editing alpha last puts it first, although it is the oldest live match.
  const edit = await context.request.patch(`/api/notes/${alpha}`, {
    data: { bodyHtml: '<p>okpx, edited</p>' },
  });
  expect(edit.ok(), `edit failed: ${edit.status()}`).toBeTruthy();
}

async function search(page: Page, words: string) {
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).click();
  await page.getByRole('textbox', { name: 'Search' }).fill(words);
}

for (const extras of [false, true]) {
  test(`word search lists matches by last edit, pinned in line, archive apart (extras ${
    extras ? 'on' : 'off'
  })`, async ({ context, page }) => {
    await signUpFreshUser(context);
    if (extras) await enableExtras(context);
    await seed(context);

    await search(page, 'okpx');
    await expect(page.getByRole('heading', { name: 'Archive' })).toBeVisible();
    await expect
      .poll(() => resultsOrder(page))
      .toEqual([
        'Okpx alpha',
        'Okpx gamma',
        'Okpx pinned',
        'Okpx beta',
        '# Archive',
        'Okpx new archive',
        'Okpx old archive',
      ]);
    // No Pinned/Others split in search.
    await expect(page.getByRole('heading', { name: 'Pinned' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Others' })).toHaveCount(0);
  });
}

test.describe('in Portuguese', () => {
  test.use({ locale: 'pt-BR' });

  test('the archived matches sit under "Arquivadas"', async ({ context, page }) => {
    await signUpFreshUser(context);
    await seed(context);

    await page.goto('/');
    await page.getByRole('textbox', { name: 'Pesquisa' }).click();
    await page.getByRole('textbox', { name: 'Pesquisa' }).fill('okpx');
    await expect
      .poll(() => resultsOrder(page))
      .toEqual([
        'Okpx alpha',
        'Okpx gamma',
        'Okpx pinned',
        'Okpx beta',
        '# Arquivadas',
        'Okpx new archive',
        'Okpx old archive',
      ]);
  });
});
