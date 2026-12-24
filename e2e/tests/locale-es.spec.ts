import { expect, type Page, test } from '@playwright/test';
import { cardByTitle, cardRootByTitle, signUpFreshUser } from './helpers.js';

/**
 * Spanish smoke walk. The browser asks for es-ES, the app picks Spanish by
 * itself, and every main screen is visited. Two things fail the test: an i18n
 * "missing key" warning (a key the Spanish bundle lacks falls back to English
 * silently, which only the warning reveals) and a raw key on screen.
 *
 * Spanish wording is unverified against keep.google.com (docs/i18n/es-status.md).
 */
test.use({ locale: 'es-ES' });

/** A visible text that is only a translation key: `someKey`, `some_key`, `ns.key`. */
const RAW_KEY = /^[a-z][a-z0-9]*(?:[A-Z_][A-Za-z0-9]*)+(?:\.[a-z_]+)*$|^[a-z]+\.[a-z_]+$/;

async function expectNoRawKeys(page: Page, where: string) {
  const texts = await page.evaluate(`(() => {
    const out = [];
    for (const line of document.body.innerText.split('\\n')) out.push(line.trim());
    for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
      for (const a of ['aria-label', 'placeholder', 'title']) {
        const v = el.getAttribute(a);
        if (v) out.push(v.trim());
      }
    }
    return out;
  })()`);
  const raw = (texts as string[]).filter((t) => RAW_KEY.test(t));
  expect(raw, `raw translation keys on ${where}`).toEqual([]);
}

test('the whole UI reads Spanish, with no missing key and no raw key', async ({
  context,
  page,
}) => {
  const warnings: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('[i18n]')) warnings.push(msg.text());
  });

  await signUpFreshUser(context);
  const created = await context.request.post('/api/notes', {
    data: { type: 'text', title: 'Nota de prueba', bodyHtml: '<p>cuerpo de la nota</p>' },
  });
  expect(created.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');

  // Board and composer.
  await expect(page.getByLabel('Añade una nota…')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Recordatorios' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Archivadas' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Papelera' })).toBeVisible();
  await page.getByLabel('Añade una nota…').click();
  await expect(page.getByLabel('Título', { exact: true })).toBeVisible();
  await page.getByLabel('Añade una nota…').press('Escape');
  await expectNoRawKeys(page, 'the board');

  // A note, its card menu and the editor.
  const card = cardRootByTitle(page, 'Nota de prueba');
  await card.hover();
  await card.getByRole('button', { name: 'Más', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Eliminar la nota' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Añadir etiqueta' })).toBeVisible();
  await expectNoRawKeys(page, 'the card menu');
  await page.keyboard.press('Escape');

  await cardByTitle(page, 'Nota de prueba').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Archivar', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Opciones de formato' })).toBeVisible();
  await expectNoRawKeys(page, 'the editor');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Labels dialog.
  await page.getByRole('button', { name: 'Editar etiquetas' }).click();
  const create = page.getByRole('textbox', { name: 'Crear etiqueta' });
  await expect(create).toBeVisible();
  await create.fill('Trabajo');
  await create.press('Enter');
  await expectNoRawKeys(page, 'the labels dialog');
  await page.getByRole('button', { name: 'Hecho' }).click();
  await expect(page.getByRole('link', { name: 'Trabajo' })).toBeVisible();

  // Reminder, then the reminders view.
  await card.hover();
  await card.getByRole('button', { name: 'Recordármelo' }).click();
  await expect(page.getByRole('menuitem', { name: 'Mañana' })).toBeVisible();
  await expectNoRawKeys(page, 'the reminder menu');
  await page.getByRole('menuitem', { name: 'Mañana' }).click();
  await page.getByRole('link', { name: 'Recordatorios' }).click();
  await expect(cardByTitle(page, 'Nota de prueba')).toBeVisible();
  await expectNoRawKeys(page, 'reminders');

  // Settings.
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('menuitem', { name: 'Ajustes' }).click();
  const settings = page.getByRole('dialog');
  await expect(settings.getByText('Notas y listas')).toBeVisible();
  await expectNoRawKeys(page, 'settings');
  await page.keyboard.press('Escape');

  // Search.
  await page.getByRole('link', { name: 'Notas', exact: true }).click();
  await page.getByPlaceholder('Busca lo que quieras', { exact: true }).fill('prueba');
  await page.keyboard.press('Enter');
  await expect(cardByTitle(page, 'Nota de prueba')).toBeVisible();
  await expectNoRawKeys(page, 'search');
  await page.getByPlaceholder('Busca lo que quieras', { exact: true }).fill('zzzzzz');
  await expect(page.getByText('No hay resultados que coincidan.')).toBeVisible();

  // Archive and trash.
  await page.getByRole('link', { name: 'Archivadas' }).click();
  await expect(page.getByText('Tus notas archivadas se mostrarán aquí')).toBeVisible();
  await expectNoRawKeys(page, 'the archive');
  await page.getByRole('link', { name: 'Papelera' }).click();
  await expect(page.getByText('No hay notas en la papelera')).toBeVisible();
  await expectNoRawKeys(page, 'the trash');

  expect(warnings, 'i18n missing-key warnings').toEqual([]);
});
