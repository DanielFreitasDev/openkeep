import { splitLabelPath } from '@openkeep/shared';

/** What typing in a note may offer to finish: Keep's own rules and limits (its script, 2026-12-22). */
export type MenuOption =
  /** `name` is what follows the `#`; `text` says where a nested label sits. */
  | { kind: 'label'; id: string; name: string; text: string }
  /** `full`: there is no room for another label. */
  | { kind: 'create'; name: string; text: string; full: boolean }
  /** A completed item that starts with the `typed` words. */
  | { kind: 'item'; key: string; text: string; typed: string };

const OPTIONS_MAX = 10;
const ITEMS_MAX = 2;
const TYPED_MIN = 2;
const TYPED_MAX = 45;

/** The `#word` the caret is at the end of: where it starts, and what follows the `#`. */
export function hashWord(text: string, at: number): { from: number; query: string } | null {
  const word = /(?<!\S)#(\S*)$/.exec(text.slice(0, at));
  return word ? { from: word.index, query: word[1] ?? '' } : null;
}

/**
 * The labels that have `query` in their name, in the drawer's order, and the
 * making of a new one where none is called that. The text's menu stops at ten
 * rows; the title's shows them all.
 */
export function labelOptions(
  labels: readonly { label: { id: string; name: string }; path: string }[],
  query: string,
  { full, max = OPTIONS_MAX }: { full: boolean; max?: number },
): MenuOption[] {
  const wanted = query.toLowerCase();
  const rows = labels
    .filter(({ path }) => path.toLowerCase().includes(wanted))
    .map(({ label, path }): MenuOption => ({ kind: 'label', ...label, text: path }));
  const name = splitLabelPath(query).at(-1);
  if (name === undefined || rows.some((row) => isNamed(row, wanted))) return rows.slice(0, max);
  return [...rows.slice(0, max - 1), { kind: 'create', name, text: query, full }];
}

const isNamed = (option: MenuOption, wanted: string) =>
  option.kind === 'label' &&
  (option.name.toLowerCase() === wanted || option.text.toLowerCase() === wanted);

/** The row the title's menu has highlighted from the start: the label of that name, or the first. */
export function bestOption(options: readonly MenuOption[], query: string): number {
  return Math.max(
    0,
    options.findIndex((option) => isNamed(option, query.toLowerCase())),
  );
}

/** The completed items an open one may turn out to be: the ones that start like it. */
export function completedOptions(
  completed: readonly { key: string; text: string }[],
  typed: string,
): MenuOption[] {
  if (typed.length < TYPED_MIN || typed.length > TYPED_MAX) return [];
  const start = typed.toLowerCase();
  const byText = new Map(
    completed
      .filter(({ text }) => text.toLowerCase().startsWith(start))
      .map(({ key, text }) => [text, key]),
  );
  return [...byText].slice(0, ITEMS_MAX).map(([text, key]) => ({ kind: 'item', key, text, typed }));
}

/**
 * The row an arrow takes the highlight to. In the text there is a stop without
 * any between the last and the first, where Enter is only Enter; the title's
 * menu goes round. A row that cannot be picked is passed over.
 */
export function nextOption(
  options: readonly MenuOption[],
  active: number | null,
  delta: 1 | -1,
  round: boolean,
): number | null {
  const last = options.filter((o) => o.kind !== 'create' || !o.full).length - 1;
  const next = active === null ? (delta === 1 ? 0 : -1) : active + delta;
  if (next >= 0 && next <= last) return next;
  if (!round || last < 0) return null;
  return next < 0 ? last : 0;
}
