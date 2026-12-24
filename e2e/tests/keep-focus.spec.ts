import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  cardByTitle,
  cardRootByTitle,
  openNoteCard,
  seedNote,
  settledEditor,
  signUpFreshUser,
} from './helpers.js';

/**
 * What the keyboard's focus does on keep.google.com (observed 2026-12-23): where
 * Tab goes, where the focus is left, what the formatting bar makes of it, and
 * how a control shows it (MATRIX KEY-06, COMP-08, FMT-03, PAL-07, DLG-02,
 * A11Y-06).
 */
test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ context, page }) => {
  await signUpFreshUser(context);
  await seedNote(context, { title: 'Plain', bodyHtml: '<p>some words</p>' });
  await seedNote(context, {
    title: 'Pantry',
    type: 'list',
    items: [{ text: 'milk' }, { text: 'bread', checked: true }],
  });
  await page.goto('/');
  await expect(cardByTitle(page, 'Plain')).toBeVisible();
});

const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true });
const options = (scope: Page | Locator) => button(scope, 'Formatting options');
const bar = (scope: Page | Locator) => scope.getByRole('toolbar', { name: 'Formatting options' });
const composer = (page: Page) => page.locator('main .group\\/composer');
const closedField = (page: Page) =>
  page.locator('main').getByRole('textbox', { name: 'Take a note…' });

async function open(page: Page, title: string) {
  await openNoteCard(page, title);
  const note = await settledEditor(page);
  await expect(note.locator('[contenteditable="true"]').first()).toBeFocused();
  return note;
}
async function compose(page: Page, words = '') {
  await closedField(page).click();
  await expect(composer(page).locator('.tiptap')).toBeFocused();
  await page.keyboard.type(words);
}

/** What Tab goes to, one after the other. */
async function walk(page: Page, stops: number): Promise<string[]> {
  const names: string[] = [];
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    // An open note's last stop hands the focus to its first one a frame later.
    await page.waitForFunction(`!document.activeElement.hasAttribute('data-base-ui-focus-guard')`);
    names.push(
      await page.evaluate<string>(
        `(document.activeElement.getAttribute('aria-label') ?? document.activeElement.innerText).trim()`,
      ),
    );
  }
  return names;
}

test('KEY-06: from the text Tab goes to Close, the toolbar, the pin and the title', async ({
  page,
}) => {
  await open(page, 'Plain');
  expect(await walk(page, 11)).toEqual([
    'Close',
    'Background options',
    'Remind me',
    'Collaborator',
    'Add image',
    'Archive',
    'More',
    'Pin',
    'Title',
    'some words',
    'Close',
  ]);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await open(page, 'Pantry');
  expect(await walk(page, 8)).toEqual([
    'Delete',
    'Add list item',
    '1 Completed item',
    'bread',
    'list item',
    'Delete',
    'Close',
    'Background options',
  ]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await compose(page);
  expect(await walk(page, 6)).toEqual([
    'Close',
    'Background options',
    'Remind me',
    'Collaborator',
    'Add image',
    'More',
  ]);
});

test('FMT-03: the formatting button and its bar go by where the caret is, not by the focus', async ({
  page,
}) => {
  const note = await open(page, 'Plain');
  const text = note.locator('.tiptap');
  await options(note).click();
  await expect(bar(note)).toBeVisible();
  await expect(text).toBeFocused();
  // A menu takes the focus and leaves the caret where it was.
  await button(note, 'Background options').click();
  await expect(page.getByRole('radio', { name: 'Default' }).first()).toBeVisible();
  await expect(bar(note)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(note, 'Background options')).toBeFocused();
  await expect(bar(note)).toBeVisible();

  // The title takes no formatting: the bar goes, and does not come back by itself.
  await note.getByRole('textbox', { name: 'Title' }).click();
  await expect(bar(note)).toHaveCount(0);
  await expect(options(note)).toBeDisabled();
  await text.click();
  await expect(options(note)).toBeEnabled();
  await expect(bar(note)).toHaveCount(0);

  // Nor does the toolbar's bare ground.
  await options(note).click();
  const more = await button(note, 'More').boundingBox();
  const close = await button(note, 'Close').boundingBox();
  if (!more || !close) throw new Error('no toolbar on the screen');
  await page.mouse.click((more.x + more.width + close.x) / 2 + 60, close.y + 5);
  await expect(bar(note)).toHaveCount(0);
  await expect(options(note)).toBeDisabled();

  // Undo pressed with the mouse leaves the caret among the words.
  await text.click();
  await page.keyboard.type(' more');
  await button(note, 'Undo').click();
  await expect(text).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A tick on another row leaves the bar for the row with the caret.
  const list = await open(page, 'Pantry');
  await options(list).click();
  await list.getByRole('checkbox', { name: 'bread' }).click();
  await expect(list.getByRole('checkbox', { name: 'bread' })).not.toBeChecked();
  await expect(bar(list)).toBeVisible();
});

test('FMT-03: Tab lets go of the text, the toolbar key does not', async ({ page }) => {
  const note = await open(page, 'Plain');
  const text = note.locator('.tiptap');
  await options(note).click();
  await page.keyboard.press('Tab');
  await expect(button(note, 'Close')).toBeFocused();
  await expect(bar(note)).toHaveCount(0);
  await expect(options(note)).toBeDisabled();
  await page.keyboard.press('Shift+Tab');
  await expect(text).toBeFocused();
  await expect(options(note)).toBeEnabled();

  await page.keyboard.press('Alt+F10');
  await expect(options(note)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(bar(note), 'Heading 1')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(text.locator('h2')).toHaveText('some words');
  await expect(text).toBeFocused();
  await expect(bar(note)).toBeVisible();
});

test('COMP-08: closing the composer leaves the focus on it, Escape and a press elsewhere on the page', async ({
  page,
}) => {
  const closed = () => expect(composer(page).locator('.tiptap')).toHaveCount(0);
  const onPage = () =>
    expect.poll(() => page.evaluate('document.activeElement === document.body')).toBe(true);

  for (const words of ['', 'kept words']) {
    await compose(page, words);
    await page.keyboard.press('Escape');
    await closed();
    await onPage();
    // The next Tab goes on from there.
    expect(await walk(page, 1)).toEqual(['New list']);
  }
  await compose(page);
  await button(composer(page), 'Close').click();
  await closed();
  await expect(closedField(page)).toBeFocused();

  await compose(page, 'by Tab and Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await closed();
  await expect(closedField(page)).toBeFocused();

  await compose(page, 'by Ctrl+Enter');
  await page.keyboard.press('Control+Enter');
  await closed();
  await expect(closedField(page)).toBeFocused();

  await compose(page, 'by a press beside it');
  await page.mouse.click(1300, 700);
  await closed();
  await onPage();
});

test('PAL-07: the arrows walk the palette, and Tab takes a row at a time', async ({ page }) => {
  const note = await open(page, 'Plain');
  const palette = button(note, 'Background options');
  const colors = page.getByRole('radiogroup', { name: /^1 of 2/ });
  const backgrounds = page.getByRole('radiogroup', { name: /^2 of 2/ });
  const swatch = (row: Locator, name: string) => row.getByRole('radio', { name });

  await palette.focus();
  await page.keyboard.press('Enter');
  await expect(swatch(colors, 'Default')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(swatch(colors, 'Chalk')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(swatch(colors, 'Coral')).toBeFocused();
  await expect(swatch(colors, 'Coral')).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0.87)');
  await page.keyboard.press('Space');
  await expect(swatch(colors, 'Coral')).toBeChecked();

  await page.keyboard.press('ArrowDown');
  await expect(swatch(backgrounds, 'Default')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(swatch(colors, 'Coral')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(swatch(backgrounds, 'Default')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(colors).toHaveCount(0);
  await expect(button(note, 'Remind me')).toBeFocused();
});

test('DLG-02: a dialog starts on itself; Edit labels on its field, with the ✓ next', async ({
  page,
}) => {
  const dialog = page.getByRole('dialog');
  const shut = async () => {
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  };
  for (const item of ['Settings', 'Keyboard shortcuts']) {
    await button(page, 'Settings').click();
    await page.getByRole('menuitem', { name: item, exact: true }).click();
    await expect(dialog).toBeFocused();
    await shut();
  }

  await button(page, 'Edit Labels').click();
  await expect(dialog.getByRole('textbox', { name: 'Create new label' })).toBeFocused();
  await page.keyboard.type('Trips');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Enter label name' })).toHaveValue('Trips');
  expect(await walk(page, 5)).toEqual([
    'Create label',
    'Delete label',
    'Enter label name',
    'Rename label',
    'Done',
  ]);
  await expect(button(dialog, 'Done')).toHaveCSS('outline', 'rgba(0, 0, 0, 0.6) solid 2px');
  await shut();

  const note = await open(page, 'Plain');
  await button(note, 'More').click();
  await page.getByRole('menuitem', { name: 'Version history' }).click();
  const versions = page.getByRole('dialog', { name: 'Version history' });
  await expect(versions).toBeFocused();
  await expect(button(versions, 'Download')).toBeVisible();
  expect(await walk(page, 3)).toEqual(['Close', 'Download', 'Dismiss']);
  await expect(button(versions, 'Dismiss')).toHaveCSS('outline', 'rgba(0, 0, 0, 0.6) solid 2px');
});

test('A11Y-06: a control that holds the focus draws a hairline, and only for the keyboard', async ({
  page,
}) => {
  const frame = 'rgba(0, 0, 0, 0.6)';
  // The glyph and the ring of these are drawn at 54%: a darker one, for 3:1.
  const faint = 'rgba(0, 0, 0, 0.8)';
  const refresh = button(page, 'Refresh');
  const settings = button(page, 'Settings');
  const card = cardRootByTitle(page, 'Plain');
  const archive = page.getByRole('navigation').getByRole('link', { name: 'Archive' });

  // Pressed with the mouse: the focus and no ring.
  await settings.click();
  await page.keyboard.press('Escape');
  await button(page, 'List view').click();
  await expect(button(page, 'Grid view')).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');

  await page.keyboard.press('Tab');
  await refresh.focus();
  await expect(refresh).toHaveCSS('border-top-color', faint);
  await expect(refresh).toHaveCSS('opacity', '0.54');
  await expect(refresh).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await archive.focus();
  await expect(archive).toHaveCSS('border-top-color', frame);
  await button(card, 'Pin').focus();
  await expect(button(card, 'Pin')).toHaveCSS('border-top-color', frame);
  // The Google bar has a blue of its own, round the glyph's disc.
  const magnifier = page.locator('header').getByRole('button', { name: 'Search', exact: true });
  await magnifier.focus();
  await expect(magnifier.locator('span').first()).toHaveCSS('outline-color', 'rgb(11, 87, 208)');
  await expect(magnifier.locator('span').first()).toHaveCSS('outline-style', 'solid');

  const box = cardRootByTitle(page, 'Pantry').getByRole('checkbox', { name: 'milk' });
  await box.focus();
  await expect(box).toHaveCSS('outline', `${frame} solid 2px`);

  await open(page, 'Plain');
  await page.keyboard.press('Tab');
  await expect(button(page.getByRole('dialog'), 'Close')).toHaveCSS(
    'background-color',
    'rgba(95, 99, 104, 0.12)',
  );
});
