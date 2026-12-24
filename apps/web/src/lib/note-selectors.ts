import type {
  Attachment,
  Collaborator,
  FullNote,
  LinkPreview,
  NoteColor,
  NoteSort,
  SearchType,
  ThingCategory,
} from '@openkeep/shared';
import {
  classifyThings,
  comparePositions,
  extractUrls,
  htmlToPlainText,
  isBlankBody,
  isOnlyUrls,
  NOTE_COLORS,
  noteLinkHref,
  parseSearchQuery,
  positionBefore,
  previewUrls,
  reminderMoment,
  THING_CATEGORIES,
} from '@openkeep/shared';

type Pictured = Pick<Attachment, 'id' | 'kind' | 'photoAttachmentId'>;

/**
 * The picture stack a note shows: images and drawings, in order, a drawing
 * made over a photo standing in that photo's place (Keep replaces the photo
 * with it). The photo itself is not shown: it is already inside the
 * drawing's render. It stays attached because it is what makes the drawing
 * re-editable; removing the drawing removes it too, unless the extras keep it.
 */
export function selectImageStack<T extends Pictured>(attachments: readonly T[]): T[] {
  const pictures = attachments.filter((a) => a.kind === 'image' || a.kind === 'drawing');
  const present = new Set(pictures.map((a) => a.id));
  const inkOver = new Map<string, T[]>();
  for (const a of pictures) {
    const photo = a.photoAttachmentId;
    if (a.kind === 'drawing' && photo && present.has(photo)) {
      inkOver.set(photo, [...(inkOver.get(photo) ?? []), a]);
    }
  }
  const placed = new Set([...inkOver.values()].flat().map((a) => a.id));
  return pictures.flatMap((a) => (placed.has(a.id) ? [] : (inkOver.get(a.id) ?? [a])));
}

/** No title, no text and no items. */
export const isWordless = (note: FullNote) =>
  !note.title && note.items.length === 0 && isBlankBody(note.bodyHtml);

/** Nothing was put in it. A label alone is not content, as in the composer. */
export const isUntouched = (note: FullNote) =>
  isWordless(note) && note.attachments.length === 0 && !note.reminder;

/** Keep's "Empty note": nothing to read or see, and no label. Blank rows are nothing. */
export const isEmptyNote = (note: FullNote) =>
  note.labelIds.length === 0 &&
  isUntouched({
    ...note,
    title: note.title.trim(),
    items: note.items.filter((i) => i.text.trim() !== ''),
  });

/**
 * A note that holds nothing but pictures. Keep draws its card as the pictures
 * alone: no text row, and a toolbar that slides over their foot instead of
 * taking a row of its own (MATRIX CARD-13). A chip of any kind, or a person it
 * is shared with, makes it an ordinary card again.
 */
export function isPictureOnly(note: FullNote): boolean {
  return (
    note.attachments.length > 0 &&
    note.attachments.every((a) => a.kind === 'image' || a.kind === 'drawing') &&
    isWordless(note) &&
    !note.reminder &&
    note.labelIds.length === 0 &&
    note.collaborators.length <= 1 &&
    !note.locked
  );
}

/** The addresses of a note that get a preview (Keep makes them for lists too). */
export const notePreviewUrls = (note: FullNote) =>
  previewUrls(htmlToPlainText(note.bodyHtml), note.items, note.hiddenLinks);

/**
 * A text note that says nothing but the addresses shown as previews. Keep's
 * card leaves the words out and makes the previews taller, under the toolbar
 * that slides over their foot (MATRIX CARD-17). Media or a label makes it an
 * ordinary card again; a title, a reminder or a person does not.
 */
export function isLinksOnly(note: FullNote, previews: readonly LinkPreview[]): boolean {
  return (
    previews.length > 0 &&
    note.type === 'text' &&
    note.attachments.length === 0 &&
    note.labelIds.length === 0 &&
    isOnlyUrls(
      htmlToPlainText(note.bodyHtml),
      previews.map((preview) => preview.url),
    )
  );
}

export interface MainSections {
  pinned: FullNote[];
  others: FullNote[];
}

const byPosition = (a: FullNote, b: FullNote) => comparePositions(a, b);

/** ISO-8601 UTC compares lexicographically, so newest-first is a plain reverse. */
const byNewest = (key: 'updatedAt' | 'createdAt') => (a: FullNote, b: FullNote) =>
  b[key].localeCompare(a[key]) || byPosition(a, b);

/**
 * Untitled notes have no place in an alphabet, so they fall to the end in
 * manual order rather than crowding the top as a block of empty strings.
 */
const byTitle = (a: FullNote, b: FullNote) => {
  if ((a.title === '') !== (b.title === '')) return a.title === '' ? 1 : -1;
  return (
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) ||
    byPosition(a, b)
  );
};

/**
 * The comparator behind every grid. `manual` is the fractional position — the
 * only order that is stored, and the only one drag-and-drop can rewrite; the
 * others are views over the same corpus, so switching back is lossless.
 */
export function noteComparator(sort: NoteSort = 'manual'): (a: FullNote, b: FullNote) => number {
  switch (sort) {
    case 'edited':
      return byNewest('updatedAt');
    case 'created':
      return byNewest('createdAt');
    case 'title':
      return byTitle;
    default:
      return byPosition;
  }
}

/**
 * Live in some view of the board — everything the trash and the templates
 * shelf have not taken out of it.
 *
 * A template is a note kept for its shape, not for what it says, so it leaves
 * the board whole: no grid, no label, no reminder list, no search, no link
 * target. The trash is the one bucket that outranks it, because a trashed
 * template is still a trashed note and has to be restorable from there.
 */
const onBoard = (n: FullNote) => n.trashedAt === null && !n.isTemplate;

/** Main view: non-archived, non-trashed, split into PINNED / OTHERS. */
export function selectMain(notes: FullNote[], sort?: NoteSort): MainSections {
  const cmp = noteComparator(sort);
  const pinned: FullNote[] = [];
  const others: FullNote[] = [];
  for (const n of notes) {
    if (!onBoard(n) || n.archived) continue;
    (n.pinned ? pinned : others).push(n);
  }
  pinned.sort(cmp);
  others.sort(cmp);
  return { pinned, others };
}

/** Archive view: archived, non-trashed, flat. */
export function selectArchived(notes: FullNote[], sort?: NoteSort): FullNote[] {
  return notes.filter((n) => onBoard(n) && n.archived).sort(noteComparator(sort));
}

/**
 * Templates view: my starting shapes, flat.
 *
 * Sorted like any other grid (the preference applies here too) — a shelf of
 * templates is read the same way a shelf of notes is.
 */
export function selectTemplates(notes: FullNote[], sort?: NoteSort): FullNote[] {
  return notes.filter((n) => n.trashedAt === null && n.isTemplate).sort(noteComparator(sort));
}

/**
 * Whether the shelf has anything on it — the sidebar row and the "from a
 * template" entry points both hide until it does, so nobody who never makes a
 * template ever sees one. A boolean rather than the list: it is read on every
 * render of the shell, and it must not hand out a new array each time.
 */
export function selectHasTemplates(notes: FullNote[]): boolean {
  return notes.some((n) => n.trashedAt === null && n.isTemplate);
}

/** Trash view: most recently trashed first (its own order — the sort preference does not apply). */
export function selectTrashed(notes: FullNote[]): FullNote[] {
  return notes
    .filter((n) => n.trashedAt !== null && n.role === 'owner')
    .sort((a, b) => (b.trashedAt ?? '').localeCompare(a.trashedAt ?? '') || byPosition(a, b));
}

export function selectById(notes: FullNote[], id: string): FullNote | undefined {
  return notes.find((n) => n.id === id);
}

/**
 * Reminders view (REM-08), likewise unsorted by preference: notes with a
 * reminder of mine in the order of their times, so those that have gone by come
 * first. One marked as complete is not here any more.
 */
export function selectReminders(notes: FullNote[]): FullNote[] {
  return notes
    .filter((n) => onBoard(n) && n.reminder !== null && !n.reminder.completedAt)
    .sort((a, b) => reminderMoment(a.reminder!).localeCompare(reminderMoment(b.reminder!)));
}

/**
 * Label view: non-trashed notes carrying ANY of the ids, pinned split like
 * main. It takes a set rather than one id because a label view shows its
 * sub-labels' notes too — the caller passes the subtree.
 */
export function selectByLabels(
  notes: FullNote[],
  labelIds: string[],
  sort?: NoteSort,
): LabelSections {
  const wanted = new Set(labelIds);
  const labelled = notes.filter((n) => n.labelIds.some((id) => wanted.has(id)));
  // Keep's label view keeps the label's archived notes too, in their own
  // section after the others.
  return { ...selectMain(labelled, sort), archived: selectArchived(labelled, sort) };
}

export interface LabelSections extends MainSections {
  archived: FullNote[];
}

/**
 * Label state across a multi-selection: a label is `checked` when every note
 * carries it and `mixed` when only some do (Keep renders the latter as an
 * indeterminate box, and clicking it applies the label to the whole selection).
 */
export function selectBulkLabels(notes: FullNote[]): { checked: string[]; mixed: string[] } {
  const counts = new Map<string, number>();
  for (const n of notes) {
    for (const id of new Set(n.labelIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const checked: string[] = [];
  const mixed: string[] = [];
  for (const [id, count] of counts) (count === notes.length ? checked : mixed).push(id);
  return { checked, mixed };
}

// ---------------------------------------------------------------- search

export interface SearchFilters {
  /** The box as typed: free text and operators together (see parseSearchQuery). */
  q: string;
  /** Whether `label:`, `is:`, `-word`… filter; with the extras off they are words. */
  operators?: boolean | undefined;
  type?: SearchType | undefined;
  /** The label tile's subtree — the note matches if it carries any of them. */
  labelIds?: string[] | undefined;
  color?: string | undefined;
  collaboratorId?: string | undefined;
  /** A "Things" tile: the note must be classified into this category. */
  thing?: ThingCategory | undefined;
  /**
   * `label:`/`-label:` paths already resolved to ids: **one group per term**,
   * each group being a label and its descendants. Groups are ANDed and ids
   * within a group are ORed, so `label:Work label:Urgent` still means "both",
   * while `label:Work` alone also accepts a note filed only under
   * `Work/Clients`.
   *
   * The corpus carries label ids and nothing else, so the path→ids lookup
   * belongs to the caller, which holds the label list; a path nobody has
   * resolves to an empty group and matches no note, which is the honest answer
   * for `label:typo`.
   */
  labelGroups?: string[][] | undefined;
  notLabelGroups?: string[][] | undefined;
}

/**
 * Everyone I share a note with, deduped across the corpus — the "People"
 * filter tiles. Trashed notes are excluded so a person only lingers while a
 * live note still ties us together; I am never my own filter.
 */
export function selectPeople(notes: FullNote[], myId: string | undefined): Collaborator[] {
  const people = new Map<string, Collaborator>();
  for (const n of notes) {
    if (!onBoard(n)) continue;
    for (const c of n.collaborators) {
      if (c.userId !== myId) people.set(c.userId, c);
    }
  }
  return [...people.values()].sort((a, b) =>
    (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: 'base' }),
  );
}

/** Accent-fold + lowercase (client twin of the server's unaccent config). */
export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const WORD_SEPARATORS = /[^\p{L}\p{N}]+/u;

/**
 * Tokenizing a note means stripping its html and folding every accent, which
 * is far too much work to redo for all of them on every keystroke. Notes are
 * immutable in the cache — an edit produces a new object — so the tokens can
 * be cached against the note itself and die with it.
 */
const wordsCache = new WeakMap<FullNote, string[]>();

function noteSearchWords(n: FullNote): string[] {
  const cached = wordsCache.get(n);
  if (cached) return cached;
  const body = n.bodyHtml.replace(/<[^>]+>/g, ' ');
  const items = n.items.map((i) => i.text).join(' ');
  // The words read out of its pictures and recordings are the note's too:
  // Keep finds a note by a word that only one of its images holds.
  const media = n.attachments.map((a) => a.text ?? '').join(' ');
  const words = normalizeForSearch(`${n.title} ${body} ${items} ${media}`)
    .split(WORD_SEPARATORS)
    .filter(Boolean);
  wordsCache.set(n, words);
  return words;
}

/**
 * Query words, normalized once per search rather than once per note. Exported
 * because the result cards mark these same words (lib/search-highlight): what
 * is highlighted has to be what was matched.
 */
export function queryWords(q: string): string[] {
  return normalizeForSearch(q).split(WORD_SEPARATORS).filter(Boolean);
}

function matchesWords(n: FullNote, words: string[]): boolean {
  if (words.length === 0) return true;
  const textWords = noteSearchWords(n);
  return words.every((w) => textWords.some((tw) => tw.startsWith(w)));
}

/** Word-prefix match: every query word must prefix some text word. */
export function matchesQuery(n: FullNote, q: string): boolean {
  return matchesWords(n, queryWords(q));
}

// ------------------------------------------------------------- note links

/** How many notes the `[[` picker offers at once (Keep's label picker scrolls; this one ranks). */
const LINK_TARGET_LIMIT = 8;

/**
 * Candidates for a `[[` link: the corpus minus the trash and minus the note
 * being written in, most recently edited first. Recency rather than the user's
 * sort preference — the note you mean to link is nearly always one you were
 * just in, and the picker shows too few rows for an alphabet to help.
 */
export function selectLinkTargets(notes: FullNote[], excludeId: string | null, q: string) {
  return notes
    .filter((n) => onBoard(n) && n.id !== excludeId && matchesQuery(n, q))
    .sort(byNewest('updatedAt'))
    .slice(0, LINK_TARGET_LIMIT);
}

/**
 * The notes whose body links here — the "mentioned in" panel.
 *
 * The scan is a substring test over the corpus the client already holds, which
 * is the same bet the search makes: a body is html, and the href the sanitizer
 * writes is an exact, quoted shape, so no parsing is needed to tell a link from
 * a note that merely says `?note=…` in its text. Only bodies can carry links —
 * checklist items are plain text — so a list note never appears here as a source.
 */
export function selectBacklinks(notes: FullNote[], noteId: string): FullNote[] {
  const needle = `href="${noteLinkHref(noteId)}"`;
  return notes
    .filter((n) => onBoard(n) && n.id !== noteId && n.bodyHtml.includes(needle))
    .sort(byNewest('updatedAt'));
}

export interface SearchResults {
  active: FullNote[];
  archived: FullNote[];
}

/** Does the note carry this kind of content? (the `type=` chip and `has:`). */
function hasType(n: FullNote, type: SearchType): boolean {
  switch (type) {
    case 'list':
      return n.type === 'list';
    case 'url':
      return n.hasLinks || extractUrls(n.items.map((i) => i.text).join('\n')).length > 0;
    case 'reminder':
      return n.reminder !== null;
    default:
      return n.attachments.some((a) => a.kind === type);
  }
}

/**
 * The order of Keep's "Types" tiles. Only "Lists" has been seen on
 * keep.google.com (an account with list notes and nothing else); the rest
 * follow its Android app. Files are OpenKeep's own.
 */
export const KEEP_TYPE_ORDER: readonly SearchType[] = [
  'reminder',
  'list',
  'image',
  'drawing',
  'url',
  'audio',
  'file',
];

/**
 * The "Things" a note is about (Keep's automatic categories), in Keep's tile
 * order and often none.
 *
 * Classified here, on the client, over the corpus the search already holds:
 * the lists are small, the work is a few microseconds a note, and doing it
 * where the corpus lives means an added, edited or deleted note moves the
 * tiles on the very next render with no job, no column and no stale index.
 * Notes are immutable in the cache (an edit is a new object), so the answer is
 * cached against the note and dies with it, like the search words are.
 *
 * Text that arrives with a note — the text read from an image, the transcript
 * of a recording — is read too, from whichever attachment carries it. What
 * somebody took the note out of (Keep's "Remove from results") stays off.
 */
const thingsCache = new WeakMap<FullNote, readonly ThingCategory[]>();

export function noteThings(n: FullNote): readonly ThingCategory[] {
  const cached = thingsCache.get(n);
  if (cached) return cached;
  const extra: string[] = [];
  for (const a of n.attachments) {
    // `text` holds what the media-text job read: an image's words or a
    // recording's transcript (one field for both).
    if (a.text) extra.push(a.text);
  }
  const things = classifyThings({
    title: n.title,
    body: htmlToPlainText(n.bodyHtml),
    items: n.items.map((i) => i.text),
    extra,
  }).filter((thing) => !n.hiddenThings?.includes(thing));
  thingsCache.set(n, things);
  return things;
}

export interface SearchFacets {
  types: SearchType[];
  things: ThingCategory[];
  labelIds: Set<string>;
  colors: NoteColor[];
}

/**
 * What Keep's search screen offers before anything is typed: only the types,
 * labels and colours the notes actually carry. Colours appear once any note
 * has one, and then the default joins them as its own swatch (all-default
 * notes give no colour card at all). Trashed notes, and protected ones while
 * they are hidden, say nothing.
 */
export function selectSearchFacets(notes: FullNote[], revealed = false): SearchFacets {
  const types = new Set<SearchType>();
  const things = new Set<ThingCategory>();
  const labelIds = new Set<string>();
  const colors = new Set<string>();
  for (const n of notes) {
    if (!onBoard(n)) continue;
    if (n.locked && !revealed) continue;
    for (const type of KEEP_TYPE_ORDER) if (hasType(n, type)) types.add(type);
    for (const thing of noteThings(n)) things.add(thing);
    for (const id of n.labelIds) labelIds.add(id);
    colors.add(n.color);
  }
  return {
    types: KEEP_TYPE_ORDER.filter((type) => types.has(type)),
    things: THING_CATEGORIES.filter((thing) => things.has(thing)),
    labelIds,
    colors: [...colors].some((c) => c !== 'default')
      ? NOTE_COLORS.filter((c) => colors.has(c))
      : [],
  };
}

/**
 * The edited date as a UTC day, which is what `before:`/`after:` compare —
 * ISO-8601 sorts lexicographically, so the comparison is a string one. UTC
 * rather than the local day so client and server agree on the boundary
 * without either of them doing timezone math.
 */
const editedDay = (n: FullNote) => n.updatedAt.slice(0, 10);

/**
 * Instant client-side search over the corpus (Keep behavior): one section of
 * matching notes, pinned ones not set apart, then the archived matches. Both
 * are ordered by last edit, most recent first, unless an explicit sort says
 * otherwise; the trash is never searched.
 *
 * `revealed` is the session's curtain, and it is a parameter rather than a
 * guess from the note's shape: a protected note is skipped entirely while the
 * curtain is up. Its words are not in the corpus to match anyway, but the card
 * would still answer `is:pinned` or `color:mint` — and "there is a hidden note
 * about this" is precisely what the lock refuses to say.
 */
export function selectSearch(
  notes: FullNote[],
  f: SearchFilters,
  sort?: NoteSort,
  revealed = false,
): SearchResults {
  const query = parseSearchQuery(f.q, { operators: f.operators });
  const hasAny =
    !query.isEmpty ||
    f.type ||
    f.thing ||
    (f.labelIds?.length ?? 0) > 0 ||
    f.color ||
    f.collaboratorId;
  if (!hasAny) return { active: [], archived: [] };

  const words = queryWords(query.text.join(' '));
  const excluded = queryWords(query.exclude.join(' '));
  /** Any id of the group — a label stands for itself plus its sub-labels. */
  const carriesAny = (n: FullNote, group: string[]) => group.some((id) => n.labelIds.includes(id));
  const matched = notes.filter((n) => {
    if (!onBoard(n)) return false;
    if (n.locked && !revealed) return false;
    if (f.type && !hasType(n, f.type)) return false;
    if (f.thing && !noteThings(n).includes(f.thing)) return false;
    if (f.labelIds && f.labelIds.length > 0 && !carriesAny(n, f.labelIds)) return false;
    if (f.color && n.color !== f.color) return false;
    if (f.collaboratorId && !n.collaborators.some((c) => c.userId === f.collaboratorId))
      return false;

    if (!query.has.every((type) => hasType(n, type))) return false;
    if (query.notHas.some((type) => hasType(n, type))) return false;
    if (!(f.labelGroups ?? []).every((group) => carriesAny(n, group))) return false;
    if ((f.notLabelGroups ?? []).some((group) => carriesAny(n, group))) return false;
    if (query.colors.length > 0 && !query.colors.includes(n.color)) return false;
    if (query.notColors.includes(n.color)) return false;
    if (query.pinned !== undefined && n.pinned !== query.pinned) return false;
    if (query.archived !== undefined && n.archived !== query.archived) return false;
    if (query.before !== undefined && !(editedDay(n) < query.before)) return false;
    if (query.after !== undefined && !(editedDay(n) >= query.after)) return false;

    // An excluded word must not prefix any word of the note — the mirror of
    // the positive match, so `café -moído` behaves like `café` minus those.
    if (excluded.some((w) => matchesWords(n, [w]))) return false;
    return matchesWords(n, words);
  });

  // Keep lists search results by last edit, newest first, whatever the board's
  // order: the board's hand-made order says nothing about what you are looking
  // for. An explicit sort chosen in the extras still applies.
  const cmp = !sort || sort === 'manual' ? byNewest('updatedAt') : noteComparator(sort);
  return {
    active: matched.filter((n) => !n.archived).sort(cmp),
    archived: matched.filter((n) => n.archived).sort(cmp),
  };
}

/** The place over every other note's, where Keep puts one that is new or has moved. */
export function topOf(notes: readonly FullNote[] | undefined): string {
  let first: string | null = null;
  for (const { position } of notes ?? []) if (first === null || position < first) first = position;
  return positionBefore(first);
}

// ---------------------------------------------------------------- cache ops

export function upsertNote(list: FullNote[] | undefined, note: FullNote): FullNote[] {
  const notes = list ?? [];
  const idx = notes.findIndex((n) => n.id === note.id);
  if (idx === -1) return [...notes, note];
  const next = [...notes];
  next[idx] = note;
  return next;
}

export function mergeNote(
  list: FullNote[] | undefined,
  id: string,
  patch: Partial<FullNote>,
): FullNote[] {
  const notes = list ?? [];
  return notes.map((n) => (n.id === id ? { ...n, ...patch } : n));
}

/**
 * A note's attachments with this one in its place: where it was, right after
 * `after` (a new page of its drawings), or last.
 */
export function placeAttachment<T extends { id: string }>(
  list: readonly T[],
  attachment: T,
  after?: string,
): T[] {
  if (list.some((a) => a.id === attachment.id)) {
    return list.map((a) => (a.id === attachment.id ? attachment : a));
  }
  const at = list.findIndex((a) => a.id === after);
  return at === -1 ? [...list, attachment] : list.toSpliced(at + 1, 0, attachment);
}

export function removeNote(list: FullNote[] | undefined, id: string): FullNote[] {
  return (list ?? []).filter((n) => n.id !== id);
}
