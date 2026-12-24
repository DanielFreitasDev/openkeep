import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  type BrowserContext,
  type CDPSession,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { escapeVisible, firstDifference } from '../../scripts/parity/text-compare.mjs';
import { cardRootByTitle, openNoteCard, signUpFreshUser } from './helpers.js';

/**
 * Literal text parity in the browser: OpenKeep's rendered accessible names,
 * visible texts and placeholders against Keep's, read off keep.google.com in
 * English, Portuguese and Spanish (docs/parity/keep-strings/). An element is
 * found by its role and Keep's name (Playwright's lenient match), then its
 * name is read from Chrome's own accessibility tree and compared code unit by
 * code unit: no trim, no normalization, no case folding. The i18n values
 * themselves are checked by apps/web/src/i18n/keep-strings.test.ts.
 */

type Lang = 'en' | 'pt-BR' | 'es';
interface Reference {
  strings: Record<string, string>;
}
interface CatalogEntry {
  id: string;
  state: string;
  selector: string;
  openkeep: { deviationIn?: Record<string, { value: string }> };
}

const ref = (file: string) =>
  JSON.parse(
    readFileSync(new URL(`../../docs/parity/keep-strings/${file}`, import.meta.url), 'utf8'),
  );
const CATALOG = new Map(
  (ref('catalog.json').entries as CatalogEntry[]).map((e) => [e.id, e] as const),
);
const REFERENCES: Record<Lang, Reference> = {
  en: ref('en.json'),
  'pt-BR': ref('pt-BR.json'),
  es: ref('es.json'),
};

/** Keep's text for an entry in a language, or what OpenKeep declares instead; undefined when Keep's was not captured. */
function expectedText(lang: Lang, id: string): string | undefined {
  const entry = CATALOG.get(id);
  if (!entry) throw new Error(`no catalog entry ${id}`);
  return entry.openkeep.deviationIn?.[lang]?.value ?? REFERENCES[lang].strings[id];
}

type Channel = 'name' | 'text' | 'placeholder';

class Checker {
  readonly failures: string[] = [];
  checked = 0;
  constructor(
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly lang: Lang,
  ) {}

  /** Chrome's computed accessible name of the one element the locator finds. */
  private async axName(target: Locator): Promise<string> {
    await target.evaluate((el) => el.setAttribute('data-keep-strings-probe', ''));
    try {
      const { root } = await this.cdp.send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await this.cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '[data-keep-strings-probe]',
      });
      const { nodes } = await this.cdp.send('Accessibility.getPartialAXTree', {
        nodeId,
        fetchRelatives: false,
      });
      return String(nodes[0]?.name?.value ?? '');
    } finally {
      await target.evaluate((el) => el.removeAttribute('data-keep-strings-probe'));
    }
  }

  /**
   * Compares one entry. `find` gets Keep's string and returns the locator of
   * the element that should carry it; the channel says what to read from it.
   */
  async check(id: string, find: (expected: string) => Locator, channel: Channel = 'name') {
    const expected = expectedText(this.lang, id);
    if (expected === undefined) return;
    this.checked += 1;
    const entry = CATALOG.get(id) as CatalogEntry;
    const where = `scenario=${entry.state} selector=${entry.selector} language=${this.lang} id=${id}`;
    const target = find(expected).first();
    try {
      await target.waitFor({ state: 'attached', timeout: 3_000 });
    } catch {
      this.fail(`${where}\n  no element found for ${JSON.stringify(expected)}`);
      return;
    }
    const received =
      channel === 'name'
        ? await this.axName(target)
        : channel === 'placeholder'
          ? ((await target.getAttribute('placeholder')) ?? '')
          : // innerText: the rendered text, as Keep's capture read it (no icon whitespace).
            await target.evaluate((el) => (el as unknown as { innerText: string }).innerText);
    const diff = firstDifference(expected, received);
    if (!diff) return;
    const side = (s: typeof diff.expected) =>
      s ? `${s.codePoint}${s.name ? ` ${s.name}` : ''}` : 'end of string';
    this.fail(
      [
        where,
        `  expected ${JSON.stringify(expected)}  ${escapeVisible(expected)}`,
        `  received ${JSON.stringify(received)}  ${escapeVisible(received)}`,
        `  first difference at index ${diff.utf16Index}: expected ${side(diff.expected)}, received ${side(diff.received)}`,
      ].join('\n'),
    );
  }

  private fail(report: string) {
    this.failures.push(report);
    // Printed as it happens, so a run cut short still says what differed.
    console.info(report);
  }

  /** The page-wide live region's last sentence. */
  async announcement(id: string) {
    await this.check(id, () => this.page.getByTestId('live-announcer'), 'text');
  }
}

async function seed(context: BrowserContext) {
  const post = async (data: Record<string, unknown>) => {
    const res = await context.request.post('/api/notes', {
      data: { id: randomUUID(), color: 'default', background: 'none', ...data },
    });
    expect(res.ok(), `seed failed: ${res.status()}`).toBeTruthy();
    return (await res.json()) as { id: string };
  };
  await post({ type: 'text', title: 'KS pinned', bodyHtml: '<p>pinned body</p>', pinned: true });
  await post({
    type: 'list',
    title: 'KS list',
    items: [
      { text: 'KS one', checked: false },
      { text: 'KS two', checked: true },
    ],
  });
  // An address: the search screen has its "Types" from the second kind of note on.
  const archived = await post({
    type: 'text',
    title: 'KS archived',
    bodyHtml: '<p>https://example.com</p>',
  });
  const state = await context.request.patch(`/api/notes/${archived.id}/state`, {
    data: { archived: true },
  });
  expect(state.ok()).toBeTruthy();
  const trashed = await post({ type: 'text', title: 'KS trashed', bodyHtml: '<p>t</p>' });
  expect((await context.request.post(`/api/notes/${trashed.id}/trash`)).ok()).toBeTruthy();
}

for (const [lang, browserLocale] of [
  ['en', 'en-US'],
  ['pt-BR', 'pt-BR'],
  ['es', 'es-ES'],
] as const) {
  test.describe(`Keep's strings in ${lang}`, () => {
    test.use({ locale: browserLocale });

    test('rendered names, texts and placeholders match Keep, character by character', async ({
      context,
      page,
    }) => {
      test.setTimeout(300_000);
      await signUpFreshUser(context, 'Keep Strings');
      await seed(context);
      await page.goto('/');
      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('Accessibility.enable');
      const c = new Checker(page, cdp, lang);
      const s = (id: string) => expectedText(lang, id) ?? '';
      const banner = page.getByRole('banner');
      const btn = (scope: Page | Locator) => (name: string) =>
        scope.getByRole('button', { name, exact: true });
      await expect(page.getByLabel(s('composer.placeholder'))).toBeVisible();

      // Top bar, drawer, composer.
      await c.check('topBar.mainMenu', btn(banner));
      await c.check('topBar.search', (n) => banner.getByRole('textbox', { name: n, exact: true }));
      await c.check(
        'topBar.search.placeholder',
        (n) => banner.getByPlaceholder(n, { exact: true }),
        'placeholder',
      );
      await c.check('topBar.refresh', btn(banner));
      await c.check('topBar.listView', btn(banner));
      await c.check('topBar.settings', btn(banner));
      for (const id of ['drawer.notes', 'drawer.reminders', 'drawer.archive', 'drawer.trash']) {
        await c.check(id, (n) => page.getByRole('link', { name: n, exact: true }));
      }
      await c.check('drawer.editLabels', btn(page));
      await c.check('drawer.editLabels.text', (n) => page.getByText(n, { exact: true }), 'text');
      await c.check('drawer.archive.text', (n) => page.getByText(n, { exact: true }), 'text');
      await c.check('composer.placeholder', (n) => page.getByLabel(n, { exact: true }));
      for (const id of ['composer.newList', 'composer.newDrawing', 'composer.newImage']) {
        await c.check(id, btn(page));
      }

      // Cards: a pinned one and a list.
      const pinned = cardRootByTitle(page, 'KS pinned');
      await c.check('card.selectPinned', btn(pinned));
      await c.check('card.unpin', btn(pinned));
      const list = cardRootByTitle(page, 'KS list');
      for (const id of [
        'card.select',
        'card.pin',
        'card.background',
        'card.remind',
        'card.collaborator',
        'card.addImage',
        'card.archive',
        'card.more',
      ]) {
        await c.check(id, btn(list));
      }
      await c.check('card.completed', btn(list));

      // Gear menu.
      await banner.getByRole('button', { name: s('topBar.settings'), exact: true }).click();
      for (const id of [
        'settingsMenu.settings',
        'settingsMenu.darkTheme',
        'settingsMenu.feedback',
        'settingsMenu.help',
        'settingsMenu.appDownloads',
        'settingsMenu.shortcuts',
      ]) {
        await c.check(id, (n) => page.getByRole('menuitem', { name: n, exact: true }));
      }
      await page.keyboard.press('Escape');

      // The list card's More menu.
      await list.hover();
      await list.getByRole('button', { name: s('card.more'), exact: true }).click();
      for (const id of [
        'noteMenu.addLabel',
        'noteMenu.addDrawing',
        'noteMenu.makeACopy',
        'noteMenu.hideCheckboxes',
        'noteMenu.versionHistory',
        'noteMenu.deleteNote',
      ]) {
        await c.check(id, (n) => page.getByRole('menuitem', { name: n, exact: true }));
      }
      await page.keyboard.press('Escape');

      // A new list in the composer: Keep's announcement and the item's names.
      await page.getByRole('button', { name: s('composer.newList'), exact: true }).click();
      await c.announcement('composer.convertedToList');
      const main = page.locator('main');
      await c.check('composer.title', (n) => main.getByRole('textbox', { name: n, exact: true }));
      await c.check('list.item', (n) => main.getByRole('textbox', { name: n, exact: true }));
      await c.check('list.item.delete', btn(main));
      await c.check('list.addItem', btn(main));
      await c.check('composer.close', btn(main));
      await c.check('composer.formatting', btn(main));
      await c.check('composer.undo', btn(main));
      await c.check('composer.redo', btn(main));
      await main.getByRole('button', { name: s('composer.close'), exact: true }).click();

      // The list note open: palette and reminder menu.
      await openNoteCard(page, 'KS list');
      const dialog = page.getByRole('dialog');
      await c.check('editor.close', btn(dialog));
      await dialog.getByRole('button', { name: s('card.background'), exact: true }).click();
      await c.check('palette.label', (n) => page.getByRole('dialog', { name: n, exact: true }));
      for (const id of ['palette.colorGroup', 'palette.backgroundGroup']) {
        await c.check(id, (n) => page.getByRole('radiogroup', { name: n, exact: true }));
      }
      for (const k of ['default', 'coral', 'peach', 'sand', 'mint', 'sage', 'fog', 'storm']) {
        await c.check(`palette.color.${k}`, (n) =>
          page.getByRole('radio', { name: n, exact: true }),
        );
      }
      for (const k of ['dusk', 'blossom', 'clay', 'chalk', 'groceries', 'places', 'celebration']) {
        const id = ['groceries', 'places', 'celebration'].includes(k)
          ? `palette.background.${k}`
          : `palette.color.${k}`;
        await c.check(id, (n) => page.getByRole('radio', { name: n, exact: true }));
      }
      await page.keyboard.press('Escape');
      await dialog.getByRole('button', { name: s('card.remind'), exact: true }).click();
      for (const id of [
        'reminderMenu.title',
        'reminderMenu.tomorrow',
        'reminderMenu.nextWeek',
        'reminderMenu.pick',
      ]) {
        await c.check(id, (n) => page.getByText(n, { exact: true }), 'text');
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      // Search: the filter regions.
      await banner.getByRole('textbox', { name: s('topBar.search'), exact: true }).click();
      await c.check('search.typesRegion', (n) =>
        page.getByRole('region', { name: n, exact: true }),
      );
      await c.check('search.type.list', btn(page));
      await page.getByRole('link', { name: s('drawer.notes'), exact: true }).click();

      // Archive and Trash: Keep says where it went, and names the marks after them.
      await page.getByRole('link', { name: s('drawer.archive'), exact: true }).click();
      await c.announcement('view.archive.switched');
      await c.check('view.archive.heading', (n) =>
        page.getByRole('heading', { name: n, exact: true, level: 1 }),
      );
      const archived = cardRootByTitle(page, 'KS archived');
      await c.check('card.selectArchived', btn(archived));
      await c.check('card.unarchive', btn(archived));
      await page.getByRole('link', { name: s('drawer.trash'), exact: true }).click();
      await c.announcement('view.trash.switched');
      await c.check('trash.banner', (n) => page.getByText(n, { exact: true }), 'text');
      await c.check('trash.empty', btn(page));
      const trashed = cardRootByTitle(page, 'KS trashed');
      // Keep's trashed cards also carry "Select trashed note"; OpenKeep has no selection in
      // Trash yet, so only the key is checked (keep-strings.test.ts).
      for (const id of ['trash.deleteForever', 'trash.restore']) {
        await c.check(id, btn(trashed));
      }
      await page.getByRole('link', { name: s('drawer.reminders'), exact: true }).click();
      await c.announcement('view.reminders.switched');
      await c.check('reminders.empty', (n) => page.getByText(n, { exact: true }), 'text');
      await page.getByRole('link', { name: s('drawer.notes'), exact: true }).click();
      await c.announcement('view.notes.switched');

      // Edit labels.
      await page.getByRole('button', { name: s('drawer.editLabels'), exact: true }).click();
      const labels = page.getByRole('dialog');
      await c.check('editLabels.create', (n) =>
        labels.getByRole('textbox', { name: n, exact: true }),
      );
      await c.check(
        'editLabels.create',
        (n) => labels.getByPlaceholder(n, { exact: true }),
        'placeholder',
      );
      await c.check('editLabels.cancel', btn(labels));
      await c.check('editLabels.done', btn(labels));
      await labels.getByRole('button', { name: s('editLabels.done'), exact: true }).click();

      // Keyboard shortcuts: Keep's rows, with the spoken description in the second cell.
      await banner.getByRole('button', { name: s('topBar.settings'), exact: true }).click();
      await page.getByRole('menuitem', { name: s('settingsMenu.shortcuts'), exact: true }).click();
      const shortcuts = page.getByRole('dialog');
      await c.check('shortcuts.title', (n) => page.getByRole('dialog', { name: n, exact: true }));
      await c.check('shortcuts.table', (n) =>
        shortcuts.getByRole('table', { name: n, exact: true }),
      );
      for (const g of ['navigation', 'application', 'actions', 'editor']) {
        await c.check(`shortcuts.group.${g}`, (n) =>
          shortcuts.getByRole('columnheader', { name: n, exact: true }),
        );
      }
      const rows = shortcuts.getByRole('row');
      for (let i = 1; i <= 27; i += 1) {
        const n = String(i).padStart(2, '0');
        const description = s(`shortcuts.row${n}.description`);
        const row = rows.filter({
          has: page.getByRole('cell', { name: description, exact: true }),
        });
        await c.check(`shortcuts.row${n}.title`, (t) =>
          row.getByRole('cell', { name: t, exact: true }),
        );
        await c.check(`shortcuts.row${n}.description`, () =>
          row.getByRole('cell', { name: description, exact: true }),
        );
        await c.check(
          `shortcuts.row${n}.keys`,
          () => row.getByRole('cell').nth(1).locator('[aria-hidden="true"]'),
          'text',
        );
      }
      await page.keyboard.press('Escape');

      // Settings.
      await banner.getByRole('button', { name: s('topBar.settings'), exact: true }).click();
      await page.getByRole('menuitem', { name: s('settingsMenu.settings'), exact: true }).click();
      const settings = page.getByRole('dialog');
      await c.check('settings.title', (n) => page.getByRole('dialog', { name: n, exact: true }));
      for (const id of [
        'settings.addToBottom',
        'settings.moveChecked',
        'settings.richPreviews',
        'settings.darkTheme',
        'settings.enableSharing',
      ]) {
        await c.check(id, (n) => settings.getByRole('checkbox', { name: n, exact: true }));
      }
      for (const id of ['settings.notesAndLists', 'settings.sharing']) {
        await c.check(id, (n) => settings.getByRole('heading', { name: n, exact: true }));
      }
      await c.check('dialog.cancel', btn(settings));
      await c.check('dialog.save', btn(settings));

      expect(c.checked).toBeGreaterThan(100);
      expect(c.failures, c.failures.join('\n\n')).toEqual([]);
    });
  });
}

test.describe('Keep announces checkbox changes in an open note', () => {
  test('Ctrl+Shift+8 says "Checkboxes shown", then "Checkboxes hidden"', async ({
    context,
    page,
  }) => {
    await signUpFreshUser(context);
    const res = await context.request.post('/api/notes', {
      data: { id: randomUUID(), type: 'text', title: 'KS text', bodyHtml: '<p>line</p>' },
    });
    expect(res.ok()).toBeTruthy();
    await page.goto('/');
    await cardRootByTitle(page, 'KS text').click();
    const dialog = page.getByRole('dialog', { name: 'KS text' });
    await dialog.getByRole('textbox', { name: 'Title' }).focus();
    await page.keyboard.press('Control+Shift+8');
    await expect(dialog.getByText('Checkboxes shown', { exact: true })).toBeAttached();
    await expect(dialog.getByRole('textbox', { name: 'list item', exact: true })).toHaveCount(1);
    await dialog.getByRole('textbox', { name: 'Title' }).focus();
    await page.keyboard.press('Control+Shift+8');
    await expect(dialog.getByText('Checkboxes hidden', { exact: true })).toBeAttached();
  });
});

/**
 * Keep's snackbars, read off keep.google.com on 2026-12-19 in each language:
 * archive, Undo, "Action undone", trash and "Make a copy". The box was 452px
 * wide at 30px from the left and bottom edges, #323232, 64px high with Undo
 * and 54px without.
 */
for (const [lang, browserLocale] of [
  ['en', 'en-US'],
  ['pt-BR', 'pt-BR'],
  ['es', 'es-ES'],
] as const) {
  test.describe(`Keep's snackbars in ${lang}`, () => {
    test.use({ locale: browserLocale });

    test('archive, undo and copy say what Keep says, in Keep’s box', async ({ context, page }) => {
      const strings = (ref(`${lang}.json`) as Reference).strings;
      const say = (id: string) => {
        const text = strings[id];
        if (text === undefined) throw new Error(`no ${lang} reference for ${id}`);
        return text;
      };
      await signUpFreshUser(context, 'Snackbar User');
      const res = await context.request.post('/api/notes', {
        data: { id: randomUUID(), type: 'text', title: 'KS snack', bodyHtml: '<p>s</p>' },
      });
      expect(res.ok()).toBeTruthy();
      await page.goto('/');
      const snackbar = page.locator('output[aria-live="polite"]').filter({ hasText: /\S/ }).last();
      const box = async () => {
        const rect = await snackbar.boundingBox();
        const viewport = page.viewportSize();
        if (!rect || !viewport) throw new Error('snackbar not laid out');
        return {
          left: Math.round(rect.x),
          bottomGap: Math.round(viewport.height - rect.y - rect.height),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      };

      const card = cardRootByTitle(page, 'KS snack');
      await card.hover();
      await card.getByRole('button', { name: say('card.archive'), exact: true }).click();
      await expect(snackbar).toContainText(say('snackbar.archived'));
      const undo = snackbar.getByRole('button', { name: say('snackbar.undo'), exact: true });
      await expect(undo).toBeVisible();
      // Polled: it rises into its place.
      await expect.poll(box).toEqual({ left: 30, bottomGap: 30, width: 452, height: 64 });
      await expect(snackbar).toHaveCSS('background-color', 'rgb(50, 50, 50)');

      await undo.click();
      await expect(snackbar).toHaveText(say('snackbar.undone'));
      await expect.poll(async () => (await box()).height).toBe(54);
      await expect(cardRootByTitle(page, 'KS snack')).toBeVisible();

      await page.keyboard.press('Escape');
      await openNoteCard(page, 'KS snack');
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: say('card.more'), exact: true }).click();
      await page.getByRole('menuitem', { name: say('noteMenu.makeACopy'), exact: true }).click();
      await expect(snackbar).toContainText(say('snackbar.copied'));
    });
  });
}
