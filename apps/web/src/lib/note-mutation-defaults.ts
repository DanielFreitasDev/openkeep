import type {
  ContentBase,
  ContentBaseText,
  ContentField,
  ConvertNote,
  ConvertRefusal,
  CreateItemInput,
  CreateNote,
  CreateNoteItem,
  FullNote,
  ItemPatchResult,
  ItemsReplacedResult,
  NoteContentResult,
  NoteItem,
  PatchItemInput,
  PatchNoteContent,
  PatchNoteState,
} from '@openkeep/shared';
import {
  comparePositions,
  contentHash,
  idsOfLines,
  itemsToText,
  LIMITS,
  newId,
  positionsBetween,
  textToItems,
} from '@openkeep/shared';
import {
  type Mutation,
  MutationObserver,
  onlineManager,
  type QueryClient,
} from '@tanstack/react-query';
import { checkItemWithCascade } from '../components/notes/checklist-logic.js';
import i18n from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { ApiError } from './api.js';
import {
  asNewItems,
  clearAckedDraftFields,
  clearDeliveredItems,
  clearDraftItems,
  type DraftItemRow,
  dropDraftFields,
  dropTickedRows,
  dropUnmade,
  markRefusedRow,
  patchUnmade,
  readNoteDraft,
  readUnmade,
  refusedRows,
  removeNoteDraft,
  rowChanges,
  rowId,
  saveUnmade,
  settleRefusedRows,
  type UnmadeNote,
  unmarkRefusedRow,
  wordsOf,
} from './drafts.js';
import {
  createItemApi,
  deleteCheckedApi,
  deleteItemApi,
  patchItemApi,
  uncheckAllApi,
} from './items-api.js';
import { addLabelToNoteApi, removeLabelFromNoteApi } from './labels-api.js';
import { inOrder, noteWritesSettled, RESEND_AFTER_MS, wait } from './note-queue.js';
import { mergeNote, removeNote, topOf, upsertNote } from './note-selectors.js';
import * as apiNotes from './notes-api.js';
import { notesQuery } from './notes-api.js';
import { applyNotesOverlays, registerNotesOverlay } from './notes-overlay.js';
import { PAGE } from './page.js';
import { settingsQuery } from './queries.js';

/**
 * The offline outbox. Every write below carries a mutationKey and registers
 * its full lifecycle here, so a mutation paused while offline (or cut off by a
 * closed tab) is persisted to the account's IndexedDB database and resumed
 * after a reload — components hold only the key (useMutation({ mutationKey })),
 * never the implementation. `local-persist.ts` lists the same keys.
 */
export const noteMutationKeys = {
  create: ['notes', 'create'] as const,
  patchContent: ['notes', 'patchContent'] as const,
  patchState: ['notes', 'patchState'] as const,
  trash: ['notes', 'trash'] as const,
  restore: ['notes', 'restore'] as const,
  deleteForever: ['notes', 'deleteForever'] as const,
  emptyTrash: ['notes', 'emptyTrash'] as const,
  convert: ['notes', 'convert'] as const,
  setNoteLabel: ['labels', 'setNoteLabel'] as const,
  createItem: ['items', 'create'] as const,
  patchItem: ['items', 'patch'] as const,
  deleteItem: ['items', 'delete'] as const,
  uncheckAll: ['items', 'uncheckAll'] as const,
  deleteChecked: ['items', 'deleteChecked'] as const,
};

export interface ContentVars {
  id: string;
  patch: PatchNoteContent;
  /**
   * Set when the write was made offline: the server version each field was
   * edited on (DECISIONS #63). Written onto the variables by `onMutate`, so it
   * is persisted with the outbox and survives a reload.
   */
  base?: ContentBase;
  /**
   * The text each `base` hash names, so the server can merge the edit into a
   * note that moved meanwhile, as Keep does (DECISIONS #75). Captured and
   * inherited together with `base`.
   */
  baseText?: ContentBaseText;
  /** The text each field was typed over, by its hash: a write made on another one holds its words. */
  on?: ContentBase;
}

export interface NoteLabelVars {
  noteId: string;
  labelId: string;
  on: boolean;
}

/** The item is named by the device that makes it, so later writes can name it too. */
export interface CreateItemVars {
  noteId: string;
  item: CreateItemInput & { id: string; position: string };
}

export interface PatchItemVars {
  noteId: string;
  itemId: string;
  patch: PatchItemInput;
}

export interface DeleteItemVars {
  noteId: string;
  itemId: string;
}

/** The notes that were in the trash on the screen; none in a write an earlier version kept. */
export type EmptyTrashVars = { ids: string[] };

/**
 * Showing or hiding the checkboxes. The list is on screen, and typed into,
 * before the server has made it, so the device names its items (`lines`);
 * and it notes how this account has its lists written out, for the text it
 * shows until the server's is in. Both are filled in when the write is made.
 */
export interface ConvertVars extends ConvertNote {
  id: string;
  how?: { bullets: boolean; checkedLast: boolean };
  /** Rows the server refused, for it to have before the list becomes text. */
  owed?: DraftItemRow[];
}

/** Why the checkboxes could not be shown or hidden, in Keep's words. */
export const CONVERT_REFUSED: Record<ConvertRefusal, string> = {
  convert_too_many_lines: 'editor:tooManyLines',
  convert_line_too_long: 'editor:lineTooLong',
  convert_list_too_long: 'editor:listTooLong',
};

/** The note does not fit the other way: nothing changes, and nothing is sent. */
class ConvertRefused extends Error {
  constructor(readonly code: ConvertRefusal) {
    super(code);
  }
}

/** The message for a refused conversion; null when it failed for anything else. */
export function convertRefusal(err: unknown): string | null {
  const code = err instanceof ConvertRefused || err instanceof ApiError ? err.code : '';
  return code in CONVERT_REFUSED ? i18n.t(CONVERT_REFUSED[code as ConvertRefusal]) : null;
}

const CONTENT_FIELDS: readonly ContentField[] = ['title', 'bodyHtml'];

const sameKey = (m: Mutation<unknown, Error, unknown, unknown>, key: readonly string[]) =>
  m.options.mutationKey?.join('/') === key.join('/');

/**
 * The writes of one kind still queued behind `vars`, up to the next time the
 * note's checkboxes are shown or hidden: that takes the text, or the items, as
 * they are by then, so nothing after it stands in for what came before.
 */
function laterWrites<V>(
  qc: QueryClient,
  key: readonly string[],
  noteId: string,
  vars: V,
  { pastConversions = false } = {},
): V[] {
  const later = queuedWrites(qc, noteId, vars);
  const conversion = pastConversions
    ? -1
    : later.findIndex((m) => sameKey(m, noteMutationKeys.convert));
  return (conversion === -1 ? later : later.slice(0, conversion))
    .filter((m) => sameKey(m, key))
    .map((m) => m.state.variables as V);
}

/**
 * The text writes made in this page, and whether each has left it. Of any
 * other, made in a page that is gone, the server may have the text, whether or
 * not it got to say so.
 */
const typedHere = new WeakMap<ContentVars, 'waits' | 'sent'>();

/**
 * What a content write was made on: for each field the text it was typed over
 * (`on`), and the version of the server's that the device was looking at, with
 * its text (DECISIONS #75). An earlier write from here that has yet to be sent
 * knows that one: everything since was typed on top of it. One that has left is
 * itself that version, since the queue keeps them in order: told of the one
 * before, the server would take its words for another device's and keep them
 * twice. An online write with none of these before it has no base.
 */
function madeOn(
  qc: QueryClient,
  vars: ContentVars,
  { inheritOnly }: { inheritOnly: boolean },
): Required<Pick<ContentVars, 'on' | 'base' | 'baseText'>> {
  const on: ContentBase = {};
  const base: ContentBase = {};
  const baseText: ContentBaseText = {};
  const made = { on, base, baseText };
  const note = qc.getQueryData(notesQuery.queryKey)?.find((n) => n.id === vars.id);
  const queued = queuedWrites(qc, vars.id);
  const at = queued.findIndex((m) => m.state.variables === vars);
  const before = at === -1 ? queued : queued.slice(0, at);
  const has = (key: readonly string[]) => before.some((m) => sameKey(m, key));
  if (!note) return made;
  for (const field of CONTENT_FIELDS) {
    // The text a list has just been turned into, here, is nobody else's.
    const converted = field === 'bodyHtml' && has(noteMutationKeys.convert);
    if (vars.patch[field] === undefined || converted) continue;
    const earlier = before
      .filter((m) => sameKey(m, noteMutationKeys.patchContent))
      .map((m) => m.state.variables as ContentVars)
      .filter((v) => v.patch[field] !== undefined);
    // The words of a tab that was closed may be on the board by now, but the
    // editor that is open here still has its own.
    const own = earlier.findLast((v) => typedHere.has(v));
    const text = own?.patch[field] ?? note[field];
    on[field] = contentHash(text);
    const known = (own ?? earlier.at(-1))?.base?.[field];
    // A note nobody else has seen yet cannot conflict.
    if (has(noteMutationKeys.create) || (known === undefined && inheritOnly)) continue;
    if (own && known !== undefined && typedHere.get(own) === 'waits') {
      base[field] = known;
      const was = own.baseText?.[field];
      if (was !== undefined) baseText[field] = was;
    } else {
      base[field] = on[field];
      baseText[field] = text;
    }
  }
  return made;
}

/**
 * A write that had been sent was refused: those typed over it meanwhile were
 * not made on a text the server has, but on what this one was made on.
 */
function handBack(qc: QueryClient, vars: ContentVars) {
  const later = laterWrites(qc, noteMutationKeys.patchContent, vars.id, vars, {
    pastConversions: true,
  });
  for (const field of CONTENT_FIELDS) {
    const value = vars.patch[field];
    if (value === undefined) continue;
    for (const v of later.filter((v) => v.base?.[field] === contentHash(value))) {
      v.base = { ...v.base, [field]: vars.base?.[field] };
      v.baseText = { ...v.baseText, [field]: vars.baseText?.[field] };
    }
  }
}

/**
 * Only the last offline write of each field is worth sending: the ones before
 * it are keystrokes the server never needs to see, and sending them would turn
 * one conflict into one version per autosave. A superseded field is dropped
 * here and its base handed to the write that supersedes it, so the check is
 * made once, on the final text — even when that write was made after the
 * connection came back. An online write goes out as it is. So does one that the
 * later ones know nothing of, since two tabs may have written in the same note;
 * and one that they have for their base, since it had been sent by then.
 */
function coalesce(qc: QueryClient, vars: ContentVars): PatchNoteContent {
  if (vars.base === undefined) return vars.patch;
  const key = noteMutationKeys.patchContent;
  const later = laterWrites(qc, key, vars.id, vars, { pastConversions: true });
  const beforeConversion = laterWrites(qc, key, vars.id, vars);
  const send: PatchNoteContent = {};
  for (const field of CONTENT_FIELDS) {
    const value = vars.patch[field];
    if (value === undefined) continue;
    const text = contentHash(value);
    const base = vars.base[field];
    const next = (field === 'bodyHtml' ? beforeConversion : later).find(
      (v) =>
        v.patch[field] !== undefined &&
        (v.on?.[field] ?? text) === text &&
        (v.base?.[field] ?? base) === base,
    );
    if (!next) {
      send[field] = value;
      continue;
    }
    if (base !== undefined && next.base?.[field] === undefined) {
      next.base = { ...next.base, [field]: base };
      next.baseText = { ...next.baseText, [field]: vars.baseText?.[field] };
    }
  }
  // What was waved away goes as a whole list, so the last one says it all.
  if (vars.patch.hiddenLinks && !later.some((v) => v.patch.hiddenLinks)) {
    send.hiddenLinks = vars.patch.hiddenLinks;
  }
  if (vars.patch.hiddenThings && !later.some((v) => v.patch.hiddenThings)) {
    send.hiddenThings = vars.patch.hiddenThings;
  }
  return send;
}

/**
 * The same for an item. Its text goes once, whole, with the last write that
 * has it: an hour of typing offline is one request per item. Ticks, indents
 * and moves are all sent, in order: a parent's tick reaches the sub-items it
 * has at that moment.
 */
function coalesceItem(qc: QueryClient, vars: PatchItemVars): PatchItemInput {
  const retyped = laterWrites(qc, noteMutationKeys.patchItem, vars.noteId, vars).some(
    (v) => v.itemId === vars.itemId && (v.patch.text !== undefined || v.patch.html !== undefined),
  );
  if (!retyped) return vars.patch;
  const { text: _text, html: _html, ...rest } = vars.patch;
  return rest;
}

// ------------------------------------------------- optimistic appliers

/**
 * What each queued write does to the corpus. Used twice: when the write is
 * made, and over every corpus the server sends while it is still queued (the
 * notes overlay), so a refetch never shows the note as if the write had not
 * happened.
 */
function optimisticNote(list: FullNote[] | undefined, input: CreateNote & { id: string }) {
  const now = new Date().toISOString();
  const note: FullNote = {
    id: input.id,
    type: input.type ?? 'text',
    title: input.title ?? '',
    bodyHtml: input.bodyHtml ?? '',
    hasLinks: false,
    items: firstItems(input.items ?? []),
    labelIds: [],
    attachments: [],
    reminder: null,
    collaborators: [],
    role: 'owner',
    pinned: input.pinned ?? false,
    archived: false,
    isTemplate: false,
    locked: false,
    color: input.color ?? 'default',
    background: input.background ?? 'none',
    hiddenLinks: input.hiddenLinks ?? [],
    completedCollapsed: input.completedCollapsed ?? false,
    position: topOf(list),
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return note;
}

/** A list's first items, where the server will put them. */
function firstItems(items: readonly CreateNoteItem[]): NoteItem[] {
  const positions = positionsBetween(null, null, items.length);
  return items.map((item, i) => ({
    id: item.id ?? newId(),
    text: item.text,
    html: item.html ?? '',
    checked: item.checked,
    indent: item.indent,
    position: positions[i]!,
  }));
}

/** What a note holds once its checkboxes are shown or hidden. */
function converted(
  note: FullNote,
  vars: ConvertVars,
): { note: Partial<FullNote>; refused?: undefined } | { refused: ConvertRefusal } {
  const { to, back, keepText, how, owed = [] } = vars;
  if (back) {
    return {
      note: { bodyHtml: back.bodyHtml, items: to === 'list' ? firstItems(back.items) : [] },
    };
  }
  if (to === 'list') {
    if (keepText) return { note: {} };
    const { items, refused } = textToItems(note.bodyHtml);
    if (refused) return { refused };
    // On the write itself, which is what the outbox keeps: the same line has
    // the same name every time this runs, and on the server too.
    const texts = items.map((item) => item.text);
    const ids = idsOfLines(texts, vars.lines ?? []);
    const lines = texts.map((text, i) => ({ id: ids[i] ?? newId(), text }));
    vars.lines = lines;
    return {
      note: {
        bodyHtml: '',
        items: firstItems(items.map((item, i) => ({ ...item, id: lines[i]!.id }))),
      },
    };
  }
  const items = new Map(note.items.map((item) => [item.id, item]));
  for (const { id, key, html = '', ...row } of owed) {
    if (id === null || items.has(id)) items.set(id ?? key, { id: id ?? key, html, ...row });
  }
  const text = itemsToText(
    { bodyHtml: note.bodyHtml, items: [...items.values()].sort(comparePositions) },
    how ?? { bullets: false, checkedLast: true },
  );
  return text.refused ? text : { note: { bodyHtml: text.bodyHtml, items: [] } };
}

/** `update` on the items of one note; a list the device does not hold is left alone. */
function withItems(
  list: FullNote[],
  noteId: string,
  update: (items: NoteItem[]) => NoteItem[],
): FullNote[] {
  const note = list.find((n) => n.id === noteId);
  return note ? mergeNote(list, noteId, { items: update(note.items) }) : list;
}

const contentOf = (patch: PatchNoteContent): Partial<FullNote> => {
  const out: Partial<FullNote> = {};
  if (patch.title !== undefined) out.title = patch.title;
  if (patch.bodyHtml !== undefined) out.bodyHtml = patch.bodyHtml;
  if (patch.hiddenLinks !== undefined) out.hiddenLinks = patch.hiddenLinks;
  if (patch.hiddenThings !== undefined) out.hiddenThings = patch.hiddenThings;
  return out;
};

const appliers: Record<string, (list: FullNote[], vars: unknown) => FullNote[]> = {
  'notes/create': (list, vars) => {
    const input = vars as CreateNote & { id: string };
    return list.some((n) => n.id === input.id)
      ? list
      : upsertNote(list, optimisticNote(list, input));
  },
  'notes/patchContent': (list, vars) => {
    const { id, patch } = vars as ContentVars;
    return mergeNote(list, id, contentOf(patch));
  },
  'notes/patchState': (list, vars) => {
    const { id, patch } = vars as { id: string; patch: PatchNoteState };
    return mergeNote(list, id, patch);
  },
  'notes/trash': (list, vars) => {
    const note = list.find((n) => n.id === vars);
    if (!note || note.trashedAt) return list;
    return mergeNote(list, vars as string, { trashedAt: new Date().toISOString(), pinned: false });
  },
  'notes/restore': (list, vars) => {
    const note = list.find((n) => n.id === vars);
    if (!note?.trashedAt) return list;
    return mergeNote(list, vars as string, { trashedAt: null, position: topOf(list) });
  },
  'notes/deleteForever': (list, vars) => removeNote(list, vars as string),
  'notes/emptyTrash': (list, vars) => {
    const seen = (vars as EmptyTrashVars | undefined)?.ids;
    const ids = new Set(seen ?? list.map((n) => n.id));
    return list.filter((n) => n.trashedAt === null || !ids.has(n.id));
  },
  'notes/convert': (list, vars) => {
    const change = vars as ConvertVars;
    const note = list.find((n) => n.id === change.id);
    if (!note || note.type === change.to) return list;
    const next = converted(note, change);
    // Another device's words may no longer fit: the server says so in its turn.
    return next.refused ? list : mergeNote(list, change.id, { type: change.to, ...next.note });
  },
  'labels/setNoteLabel': (list, vars) => {
    const { noteId, labelId, on } = vars as NoteLabelVars;
    const note = list.find((n) => n.id === noteId);
    if (!note || note.labelIds.includes(labelId) === on) return list;
    const labelIds = on ? [...note.labelIds, labelId] : note.labelIds.filter((x) => x !== labelId);
    return mergeNote(list, noteId, { labelIds });
  },
  'items/create': (list, vars) => {
    const { noteId, item } = vars as CreateItemVars;
    return withItems(list, noteId, (items) =>
      items.some((i) => i.id === item.id) ? items : [...items, { ...item, html: item.html ?? '' }],
    );
  },
  'items/patch': (list, vars) => {
    const { noteId, itemId, patch } = vars as PatchItemVars;
    const { checked, ...fields } = patch;
    return withItems(list, noteId, (items) => {
      const next = items.map((i) => (i.id === itemId ? { ...i, ...fields } : i));
      return checked === undefined ? next : checkItemWithCascade(next, itemId, checked);
    });
  },
  'items/delete': (list, vars) => {
    const { noteId, itemId } = vars as DeleteItemVars;
    return withItems(list, noteId, (items) => items.filter((i) => i.id !== itemId));
  },
  'items/uncheckAll': (list, vars) =>
    withItems(list, vars as string, (items) =>
      items.map((i) => (i.checked ? { ...i, checked: false } : i)),
    ),
  'items/deleteChecked': (list, vars) =>
    withItems(list, vars as string, (items) => items.filter((i) => !i.checked)),
};

type PendingWrite = Mutation<unknown, Error, unknown, unknown>;

/** The note a queued write is about; `emptyTrash` is about several (`isAbout`). */
function noteIdOf(m: PendingWrite): string | undefined {
  const vars = m.state.variables as string | { id?: string; noteId?: string } | undefined;
  return typeof vars === 'string' ? vars : (vars?.noteId ?? vars?.id);
}

const isAbout = (m: PendingWrite, noteId: string) =>
  noteIdOf(m) === noteId ||
  (m.state.variables as Partial<EmptyTrashVars> | undefined)?.ids?.includes(noteId) === true;

/** The writes to a note still queued, oldest first; with `after`, those made after that one. */
function queuedWrites(qc: QueryClient, noteId: string, after?: unknown): PendingWrite[] {
  const all = qc
    .getMutationCache()
    .getAll()
    .filter(
      (m) =>
        m.state.status === 'pending' &&
        (m.options.mutationKey?.join('/') ?? '') in appliers &&
        isAbout(m, noteId),
    );
  if (after === undefined) return all;
  const index = all.findIndex((m) => m.state.variables === after);
  return index === -1 ? [] : all.slice(index + 1);
}

/**
 * Whether something typed in a note's title or text has yet to reach the
 * server. True from the very call that saves it: `isPending` of a `useMutation`
 * is only as new as the last render.
 */
export function contentUnderWay(qc: QueryClient, noteId: string): boolean {
  return queuedWrites(qc, noteId).some((m) => sameKey(m, noteMutationKeys.patchContent));
}

/** The last making of this note this page knows of, whichever way it went. */
export function createOf(qc: QueryClient, noteId: string): PendingWrite | undefined {
  return qc
    .getMutationCache()
    .getAll()
    .filter((m) => sameKey(m, noteMutationKeys.create) && noteIdOf(m) === noteId)
    .at(-1);
}

/** Resolves once the server has made the note: at first, or on a "Retry". */
function noteMade(qc: QueryClient, noteId: string): Promise<void> {
  const made = () => createOf(qc, noteId)?.state.status === 'success';
  return new Promise((resolve) => {
    if (made()) return resolve();
    const stop = qc.getMutationCache().subscribe(() => {
      if (!made()) return;
      stop();
      resolve();
    });
  });
}

/**
 * Resolves once the server has the note (`made`: it is known to), and out of
 * the Trash if it is on its way back from there.
 */
export async function noteReady(
  qc: QueryClient,
  noteId: string,
  { made = false } = {},
): Promise<void> {
  if (!made) await noteMade(qc, noteId);
  if (queuedWrites(qc, noteId).some((m) => sameKey(m, noteMutationKeys.restore))) {
    await noteWritesSettled(noteId);
  }
}

/** The lists with edits still in the outbox, or about to be text (the draft mirror leaves those to it). */
export function notesWithQueuedItems(qc: QueryClient): Set<string> {
  const ids = qc
    .getMutationCache()
    .getAll()
    .filter((m) => m.state.status === 'pending')
    .filter((m) => m.options.mutationKey?.[0] === 'items' || sameKey(m, noteMutationKeys.convert))
    .map(noteIdOf);
  return new Set(ids.filter((id) => id !== undefined));
}

/** Replay every queued write over a corpus fresh from the server. */
export function overlayPendingWrites(list: FullNote[], qc: QueryClient): FullNote[] {
  let next = list;
  for (const m of qc.getMutationCache().getAll()) {
    if (m.state.status !== 'pending') continue;
    const apply = appliers[m.options.mutationKey?.join('/') ?? ''];
    if (apply) next = apply(next, m.state.variables);
  }
  return next;
}

/**
 * Makes one of the writes above from outside `useMutation`: same lifecycle,
 * same outbox, and nothing re-renders the caller as it goes.
 */
export function writeNote<T>(
  queryClient: QueryClient,
  mutationKey: readonly string[],
  variables: unknown,
): Promise<T> {
  return new MutationObserver<T, Error, unknown>(queryClient, {
    mutationKey: [...mutationKey],
  }).mutate(variables);
}

/** Re-fires a keyed mutation (defaults supply the lifecycle); errors re-toast. */
function refire(queryClient: QueryClient, mutationKey: readonly string[], variables: unknown) {
  void writeNote(queryClient, mutationKey, variables).catch(() => undefined);
}

/** Makes a note the server does not have, as it was left here, and with what was put into it since. */
export function remakeNote(qc: QueryClient, unmade: UnmadeNote) {
  const { id } = unmade.note;
  const since = readNoteDraft(id);
  const note = { ...unmade.note, ...(since && wordsOf(since)) };
  // They are the note's own from here on: a mirror now is of what comes after.
  saveUnmade({
    ...unmade,
    note,
    ...{ labelsQueued: true, savedAt: since?.savedAt ?? unmade.savedAt },
  });
  removeNoteDraft(id);
  // On the board at once, with the pictures that are still waiting for it.
  qc.setQueryData(notesQuery.queryKey, (old) =>
    applyNotesOverlays(appliers['notes/create']!(old ?? [], note), qc),
  );
  refire(qc, noteMutationKeys.create, note);
  for (const labelId of unmade.labelIds) {
    refire(qc, noteMutationKeys.setNoteLabel, { noteId: id, labelId, on: true });
  }
  if (unmade.archived) refire(qc, noteMutationKeys.patchState, { id, patch: { archived: true } });
  if (unmade.trashed) refire(qc, noteMutationKeys.trash, id);
}

/** A note as it reads on the board, with the words that have yet to get there. */
function asLeft(note: FullNote): Omit<UnmadeNote, 'reminder' | 'invites' | 'savedAt'> {
  const { id, type, pinned, color, background, hiddenLinks, completedCollapsed } = note;
  const { fields, items } = readNoteDraft(id) ?? { fields: {} };
  const typed = new Map(items?.rows.map((row) => [rowId(row), row]));
  return {
    note: {
      ...{ id, type, pinned, color, background, hiddenLinks, completedCollapsed },
      title: fields.title?.value ?? note.title,
      bodyHtml: fields.bodyHtml?.value ?? note.bodyHtml,
      items: asNewItems(
        note.items.map((item) => {
          const { text, html } = typed.get(item.id) ?? item;
          return { ...item, text, html };
        }),
      ),
    },
    labelIds: note.labelIds,
    archived: note.archived,
    trashed: note.trashedAt !== null,
  };
}

export function registerNoteMutationDefaults(queryClient: QueryClient) {
  registerNotesOverlay(overlayPendingWrites);

  const setNotes = (updater: (list: FullNote[] | undefined) => FullNote[]) =>
    queryClient.setQueryData(notesQuery.queryKey, updater);
  const apply = (key: readonly string[], vars: unknown) =>
    setNotes((old) => appliers[key.join('/')]!(old ?? [], vars));

  /**
   * A write of a note's queue, which sends a lost request again in its place;
   * a retry of React Query's would go to the end of it.
   */
  const queued: typeof queryClient.setMutationDefaults = (key, options) =>
    queryClient.setMutationDefaults(key, { ...options, retry: false });

  /** One notice speaks for all that is refused while it is up, and its "Retry" sends all of it. */
  let refused: (() => void)[] = [];
  const retryRefused = () => {
    const again = refused;
    refused = [];
    for (const retry of again) retry();
  };
  const saveFailedToast = (retry: () => void) => {
    const { current, show } = useSnackbarStore.getState();
    if (current?.onAction !== retryRefused) refused = [];
    refused.push(retry);
    show({
      message: i18n.t('common:saveFailed'),
      actionLabel: i18n.t('common:retry'),
      onAction: retryRefused,
    });
  };

  /**
   * "Retry" on a patch: what was written since to the same fields stands (or
   * goes again itself, if it was refused as well), and only the rest is sent.
   */
  const refirePatch = <V extends { patch: object }>(
    key: readonly string[],
    vars: V,
    sameTarget: (other: V) => boolean,
  ) => {
    const all = queryClient
      .getMutationCache()
      .getAll()
      .filter((m) => sameKey(m, key));
    const since = all
      .slice(all.findIndex((m) => m.state.variables === vars) + 1)
      .map((m) => m.state.variables as V)
      .filter(sameTarget);
    const rewritten = new Set(since.flatMap((v) => Object.keys(v.patch)));
    const patch = Object.fromEntries(
      Object.entries(vars.patch).filter(([field]) => !rewritten.has(field)),
    );
    if (Object.keys(patch).length > 0) refire(queryClient, key, { ...vars, patch });
  };

  /**
   * A server reply that says the write is already done — a replay of a delete
   * that landed before the tab closed — is not a failure.
   */
  const alreadyDone = (err: unknown, statuses: number[]) =>
    err instanceof ApiError && statuses.includes(err.status);

  const noteNow = (noteId: string) =>
    queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === noteId);

  /** No longer on this device: there is nothing left to pin, label or throw away. */
  const isGone = (noteId: string) =>
    queryClient.getQueryData(notesQuery.queryKey) !== undefined && !noteNow(noteId);

  /** Queued behind the making of a note that was refused, which has said so. */
  const neverMade = (noteId: string) => createOf(queryClient, noteId)?.state.status === 'error';

  /** Deleted for good: nothing of it is to be brought back at the next boot. */
  const forgetDrafts = (noteId: string) => {
    removeNoteDraft(noteId);
    dropUnmade(noteId);
  };

  /**
   * An answer that brings a note, or its items, as the server had them when it
   * was sent: what this device did to the note since goes back on top.
   */
  const underQueue = (list: FullNote[], noteId: string, answered: unknown) =>
    queuedWrites(queryClient, noteId, answered).reduce(
      (acc, m) => appliers[m.options.mutationKey!.join('/')]!(acc, m.state.variables),
      list,
    );
  /** Whether the checkboxes are to be shown or hidden after a write now answered. */
  const convertedSince = (noteId: string, answered: unknown) =>
    queuedWrites(queryClient, noteId, answered).some((m) => sameKey(m, noteMutationKeys.convert));
  const ackItems = (
    noteId: string,
    write: unknown,
    /** The items in the answer: as the server has them now. */
    answered: readonly NoteItem[],
    update: (items: NoteItem[]) => NoteItem[],
  ) => {
    // To a note that was never made the answer is that there is no such item,
    // and what was typed waits here for the note to be made with it.
    if (neverMade(noteId)) return;
    // These items are gone, or are others, if the note was converted since.
    if (!convertedSince(noteId, write)) {
      setNotes((old) => underQueue(withItems(old ?? [], noteId, update), noteId, write));
    }
    settleRefusedRows(noteId, answered);
    // The last of the list's writes has landed (this one still counts as queued).
    const queued = queuedWrites(queryClient, noteId).filter(
      (m) => m.options.mutationKey?.[0] === 'items',
    );
    if (queued.length <= 1) clearDeliveredItems(noteId, noteNow(noteId)?.items ?? []);
  };
  /** The next boot tries it again, if nobody does before (the list's local mirror). */
  const rowRefused = (
    { noteId, itemId, unmade }: { noteId: string; itemId: string; unmade?: boolean },
    again: () => void,
  ) => {
    if (neverMade(noteId)) return;
    markRefusedRow(noteId, itemId, { unmade });
    saveFailedToast(() => {
      unmarkRefusedRow(noteId, itemId);
      again();
    });
  };
  /** An item as it reads here, whatever was typed in it since; none once it was deleted. */
  const itemNow = (noteId: string, itemId: string): CreateItemVars['item'] | undefined => {
    const row = readNoteDraft(noteId)?.items?.rows.find((r) => rowId(r) === itemId);
    const { text, html, checked, indent, position } =
      noteNow(noteId)?.items.find((i) => i.id === itemId) ?? row ?? {};
    return position === undefined
      ? undefined
      : { id: itemId, text: text!, html, checked: checked!, indent: indent!, position };
  };

  /** Has the server take a row it refused: a new one, or what was changed in one. */
  const giveRow = async (noteId: string, row: DraftItemRow) => {
    const { id, key, ...rest } = row;
    if (id === null) {
      const item = await createItemApi(noteId, { ...rest, id: key });
      // One that had got there after all reads as it did then.
      if (Object.keys(rowChanges(row, item)).length === 0) return;
    }
    try {
      await patchItemApi(noteId, rowId(row), rest);
    } catch (err) {
      if (!alreadyDone(err, [404])) throw err;
    }
  };

  queued(noteMutationKeys.create, {
    mutationFn: async (input: CreateNote & { id: string }): Promise<FullNote> => {
      try {
        return await inOrder(input.id, () => apiNotes.createNote(input));
      } catch (err) {
        // Replay of a create that already landed (client-generated id):
        // treat the 409 as delivered and converge on the server copy.
        if (err instanceof ApiError && err.status === 409 && err.code === 'conflict') {
          const existing = queryClient
            .getQueryData(notesQuery.queryKey)
            ?.find((n) => n.id === input.id);
          if (existing) return existing;
          void queryClient.invalidateQueries({ queryKey: notesQuery.queryKey });
        }
        throw err;
      }
    },
    onMutate: (input: CreateNote & { id: string }) => {
      // A list's items are named here, on the variables the outbox keeps, so
      // what is done to them before the server answers names the same ones.
      if (input.items) input.items = input.items.map((item) => ({ id: newId(), ...item }));
      apply(noteMutationKeys.create, input);
      const bare = { note: input, labelIds: [], reminder: null, invites: [] };
      saveUnmade({ ...bare, ...readUnmade(input.id), openIn: PAGE });
    },
    onSuccess: (note, input) => {
      // Media added while the create was queued is already on the cached note.
      setNotes((old) => {
        const cached = old?.find((n) => n.id === note.id);
        const local = cached?.attachments.filter(
          (a) => !note.attachments.some((b) => b.id === a.id),
        );
        const list = upsertNote(
          old,
          local?.length ? { ...note, attachments: [...note.attachments, ...local] } : note,
        );
        return underQueue(list, note.id, input);
      });
      // Whoever made it gives it the rest, if there is any.
      patchUnmade(note.id, { made: true });
    },
    onError: (_e, input) => {
      const { id } = input;
      // Deleted for good before the server heard of it: that settles it.
      if (isGone(id)) return;
      const left = noteNow(id);
      const unmade: UnmadeNote = {
        ...{ note: input, labelIds: [], reminder: null, invites: [], savedAt: Date.now() },
        ...readUnmade(id),
        ...(left && asLeft(left)),
        // Those behind it in the queue have nowhere to go, and any page may try again.
        ...{ labelsQueued: false, openIn: undefined },
      };
      saveUnmade(unmade);
      if (left) removeNoteDraft(id);
      setNotes((old) => removeNote(old, id));
      saveFailedToast(() => remakeNote(queryClient, unmade));
    },
  });

  queued(noteMutationKeys.patchContent, {
    mutationFn: (vars: ContentVars) =>
      inOrder(vars.id, async (): Promise<NoteContentResult & { superseded?: true }> => {
        const send = coalesce(queryClient, vars);
        if (Object.keys(send).length === 0) {
          // Everything here is superseded by a later write: nothing to send,
          // and the cache already shows the newer text.
          const n = queryClient.getQueryData(notesQuery.queryKey)?.find((x) => x.id === vars.id);
          return {
            id: vars.id,
            title: n?.title ?? '',
            bodyHtml: n?.bodyHtml ?? '',
            hasLinks: n?.hasLinks ?? false,
            hiddenLinks: n?.hiddenLinks ?? [],
            hiddenThings: n?.hiddenThings ?? [],
            updatedAt: n?.updatedAt ?? new Date().toISOString(),
            superseded: true,
          };
        }
        const fields = CONTENT_FIELDS.filter(
          (f) => send[f] !== undefined && vars.base?.[f] !== undefined,
        );
        const base = Object.fromEntries(fields.map((f) => [f, vars.base?.[f]]));
        const baseText = Object.fromEntries(
          fields
            .filter((f) => vars.baseText?.[f] !== undefined)
            .map((f) => [f, vars.baseText?.[f]]),
        );
        typedHere.set(vars, 'sent');
        return apiNotes.patchNoteContent(
          vars.id,
          fields.length > 0
            ? { ...send, base, ...(Object.keys(baseText).length > 0 ? { baseText } : {}) }
            : send,
        );
      }).catch((err: unknown) => {
        // Before the next in the queue leaves.
        handBack(queryClient, vars);
        throw err;
      }),
    onMutate: (vars: ContentVars) => {
      typedHere.set(vars, 'waits');
      // Made offline: remember which server version it was made on. Written
      // onto the variables themselves because they are what the outbox
      // persists and what the mutation function receives after a reload.
      // Made online on top of offline writes not yet sent (typing straight
      // after reconnecting): it inherits their base, so the check is made on
      // the final text whichever of them reaches the server first.
      if (!vars.base) {
        const { on, base, baseText } = madeOn(queryClient, vars, {
          inheritOnly: onlineManager.isOnline(),
        });
        vars.on = on;
        if (Object.keys(base).length > 0) vars.base = base;
        if (Object.keys(baseText).length > 0) vars.baseText = baseText;
      }
      apply(noteMutationKeys.patchContent, vars);
      return { sentAt: Date.now() };
    },
    onSuccess: (result: NoteContentResult & { superseded?: true }, vars: ContentVars, ctx) => {
      // Nothing was sent: the cache and the draft belong to the later write.
      if (result.superseded) return;
      // A field a later queued write sets again stays as the user left it;
      // merging this ack would flash the older text in between.
      const later = new Set(
        laterWrites(queryClient, noteMutationKeys.patchContent, vars.id, vars, {
          pastConversions: true,
        }).flatMap((v) => Object.keys(v.patch)),
      );
      // The text is in the list's items by now.
      if (convertedSince(vars.id, vars)) later.add('bodyHtml');
      const merge: Partial<FullNote> = { updatedAt: result.updatedAt };
      if (!later.has('title')) merge.title = result.title;
      if (!later.has('bodyHtml')) {
        merge.bodyHtml = result.bodyHtml;
        merge.hasLinks = result.hasLinks;
      }
      if (!later.has('hiddenLinks')) merge.hiddenLinks = result.hiddenLinks;
      if (!later.has('hiddenThings')) merge.hiddenThings = result.hiddenThings;
      setNotes((old) => mergeNote(old, result.id, merge));
      // Resumed-after-reload mutations may lose their context; sentAt 0 keeps
      // the clear equality-only, which never over-clears.
      const sentAt = (ctx as { sentAt?: number } | undefined)?.sentAt ?? 0;
      clearAckedDraftFields(result.id, vars.patch, sentAt, {
        title: result.title,
        bodyHtml: result.bodyHtml,
      });
      // Merged with another device's edit (Keep's rule, DECISIONS #75): the
      // server's text above already holds this device's words, so the local
      // draft of those fields has nothing left to restore. No notice: Keep
      // shows none.
      const merged = result.merged ?? [];
      if (merged.length > 0) dropDraftFields(result.id, merged);
    },
    onError: (_e, vars: ContentVars) => {
      if (neverMade(vars.id)) return;
      saveFailedToast(() =>
        refirePatch(noteMutationKeys.patchContent, vars, (other) => other.id === vars.id),
      );
    },
  });

  queued(noteMutationKeys.patchState, {
    mutationFn: ({ id, patch }: { id: string; patch: PatchNoteState }) =>
      inOrder(id, () => apiNotes.patchNoteState(id, patch)),
    onMutate: (vars: { id: string; patch: PatchNoteState }) =>
      apply(noteMutationKeys.patchState, vars),
    onSuccess: (result, vars) => {
      const { id, ...state } = result;
      setNotes((old) => underQueue(mergeNote(old, id, state), id, vars));
    },
    onError: (_e, vars) => {
      if (isGone(vars.id)) return;
      saveFailedToast(() =>
        refirePatch(noteMutationKeys.patchState, vars, (other) => other.id === vars.id),
      );
    },
  });

  queued(noteMutationKeys.trash, {
    mutationFn: (id: string) => inOrder(id, () => apiNotes.trashNote(id)),
    onMutate: (id: string) => {
      apply(noteMutationKeys.trash, id);
      patchUnmade(id, { trashed: true });
    },
    onSuccess: (note: FullNote, id: string) => {
      setNotes((old) => underQueue(upsertNote(old, note), id, id));
      removeNoteDraft(id);
    },
    onError: (_e, id: string) => {
      if (isGone(id)) return;
      saveFailedToast(() => refire(queryClient, noteMutationKeys.trash, id));
    },
  });

  queued(noteMutationKeys.restore, {
    mutationFn: (id: string) => inOrder(id, () => apiNotes.restoreNote(id)),
    onMutate: (id: string) => {
      apply(noteMutationKeys.restore, id);
      patchUnmade(id, { trashed: false });
    },
    onSuccess: (note: FullNote, id: string) =>
      setNotes((old) => underQueue(upsertNote(old, note), id, id)),
    onError: (_e, id: string) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.restore, id));
    },
  });

  queued(noteMutationKeys.deleteForever, {
    mutationFn: (id: string) =>
      inOrder(id, async () => {
        try {
          await apiNotes.deleteNoteForever(id);
        } catch (err) {
          // Gone already: the replay of a delete that landed before a reload.
          if (!alreadyDone(err, [404])) throw err;
        }
      }),
    onMutate: (id: string) => {
      apply(noteMutationKeys.deleteForever, id);
      forgetDrafts(id);
    },
    onError: (_e, id: string) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.deleteForever, id));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.emptyTrash, {
    mutationFn: async (vars: EmptyTrashVars | undefined) => {
      if (!vars) return void (await apiNotes.emptyTrash());
      const { ids } = vars;
      // One thrown away just now is in the server's trash only once that has
      // been sent, and one put back only then no longer is.
      await Promise.all(ids.map(noteWritesSettled));
      for (let i = 0; i < ids.length; i += LIMITS.emptyTrashIdsMax) {
        await apiNotes.emptyTrash(ids.slice(i, i + LIMITS.emptyTrashIdsMax));
      }
    },
    onMutate: (vars: EmptyTrashVars | undefined) => {
      apply(noteMutationKeys.emptyTrash, vars);
      for (const id of vars?.ids ?? []) forgetDrafts(id);
    },
    onError: (_e, vars) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.emptyTrash, vars));
    },
  });

  queued(noteMutationKeys.convert, {
    mutationFn: ({ id, how: _how, owed = [], ...change }: ConvertVars) =>
      inOrder(id, async () => {
        for (const row of owed) await giveRow(id, row);
        return apiNotes.convertNote(id, change);
      }),
    onMutate: (vars: ConvertVars) => {
      const note = queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === vars.id);
      if (!note || note.type === vars.to) return undefined;
      const settings = queryClient.getQueryData(settingsQuery.queryKey);
      vars.how = {
        bullets: settings?.openkeepExtras ?? false,
        checkedLast: settings?.moveCheckedToBottom ?? true,
      };
      // What was typed is in the writes before this one, and has moved; what
      // was refused goes along with this one, and moves when it is taken.
      if (vars.to === 'text' && !vars.back) vars.owed = refusedRows(vars.id);
      const { refused } = converted(note, vars);
      if (refused) throw new ConvertRefused(refused);
      apply(noteMutationKeys.convert, vars);
      if (vars.to === 'text' && !vars.owed?.length) clearDraftItems(vars.id);
      else if (vars.to === 'list' && !vars.keepText) dropDraftFields(vars.id, ['bodyHtml']);
      return { before: { type: note.type, bodyHtml: note.bodyHtml, items: note.items } };
    },
    onSuccess: (note: FullNote, vars: ConvertVars) => {
      const { type, bodyHtml, hasLinks, items, updatedAt } = note;
      setNotes((old) =>
        underQueue(
          mergeNote(old, vars.id, { type, bodyHtml, hasLinks, items, updatedAt }),
          vars.id,
          vars,
        ),
      );
      if (vars.owed?.length) clearDraftItems(vars.id);
    },
    onError: (err, vars: ConvertVars, ctx) => {
      const before = (ctx as { before?: Partial<FullNote> } | undefined)?.before;
      if (before) setNotes((old) => underQueue(mergeNote(old, vars.id, before), vars.id, vars));
      if (neverMade(vars.id)) return;
      const refused = convertRefusal(err);
      if (refused) useSnackbarStore.getState().show({ message: refused });
      else saveFailedToast(() => refire(queryClient, noteMutationKeys.convert, vars));
    },
  });

  queued(noteMutationKeys.setNoteLabel, {
    mutationFn: ({ noteId, labelId, on }: NoteLabelVars) =>
      inOrder(noteId, async () => {
        try {
          if (on) await addLabelToNoteApi(noteId, labelId);
          else await removeLabelFromNoteApi(noteId, labelId);
        } catch (err) {
          // Removing a label the note no longer has is the state asked for.
          if (on || !alreadyDone(err, [404])) throw err;
        }
      }),
    onMutate: (vars: NoteLabelVars) => apply(noteMutationKeys.setNoteLabel, vars),
    onError: (_e, vars: NoteLabelVars) => {
      if (isGone(vars.noteId)) return;
      saveFailedToast(() => refire(queryClient, noteMutationKeys.setNoteLabel, vars));
    },
  });

  // ------------------------------------------------------------ list items

  queued(noteMutationKeys.createItem, {
    mutationFn: ({ noteId, item }: CreateItemVars) =>
      inOrder(noteId, () => createItemApi(noteId, item), { item: item.id }),
    onMutate: (vars: CreateItemVars) => apply(noteMutationKeys.createItem, vars),
    onSuccess: (item: NoteItem, vars: CreateItemVars) =>
      ackItems(vars.noteId, vars, [item], (items) => [
        ...items.filter((i) => i.id !== item.id),
        item,
      ]),
    onError: (_e, { noteId, item: { id } }: CreateItemVars) =>
      rowRefused({ noteId, itemId: id, unmade: true }, () => {
        const item = itemNow(noteId, id);
        if (item) refire(queryClient, noteMutationKeys.createItem, { noteId, item });
      }),
  });

  queued(noteMutationKeys.patchItem, {
    mutationFn: (vars: PatchItemVars) => {
      const { noteId, itemId, patch } = vars;
      const own = Object.keys(patch).every((field) => field === 'text' || field === 'html');
      return inOrder(
        noteId,
        async (): Promise<ItemPatchResult | null> => {
          const send = coalesceItem(queryClient, vars);
          if (Object.keys(send).length === 0) return null;
          const change = () =>
            patchItemApi(noteId, itemId, send).catch((err: unknown) => {
              if (alreadyDone(err, [404])) return null;
              throw err;
            });
          // Not there: another tab is about to make it, or it was deleted
          // meanwhile on another device, and nothing is left to change.
          return (await change()) ?? (await wait(RESEND_AFTER_MS[1]!).then(change));
        },
        own ? { item: itemId } : 'items',
      );
    },
    onMutate: (vars: PatchItemVars) => apply(noteMutationKeys.patchItem, vars),
    onSuccess: (result: ItemPatchResult | null, vars: PatchItemVars) => {
      const answered = result ? [result.item, ...result.cascaded] : [];
      const acked = new Map(answered.map((i) => [i.id, i]));
      ackItems(vars.noteId, vars, answered, (items) => items.map((i) => acked.get(i.id) ?? i));
    },
    onError: (_e, vars: PatchItemVars) =>
      rowRefused(vars, () =>
        refirePatch(noteMutationKeys.patchItem, vars, (other) => other.itemId === vars.itemId),
      ),
  });

  queued(noteMutationKeys.deleteItem, {
    mutationFn: ({ noteId, itemId }: DeleteItemVars) =>
      inOrder(
        noteId,
        async () => {
          try {
            await deleteItemApi(noteId, itemId);
          } catch (err) {
            if (!alreadyDone(err, [404])) throw err;
          }
        },
        { item: itemId },
      ),
    onMutate: (vars: DeleteItemVars) => apply(noteMutationKeys.deleteItem, vars),
    onSuccess: (_result, vars: DeleteItemVars) =>
      ackItems(vars.noteId, vars, [], (items) => items.filter((i) => i.id !== vars.itemId)),
    onError: (_e, vars: DeleteItemVars) => {
      if (neverMade(vars.noteId)) return;
      saveFailedToast(() => refire(queryClient, noteMutationKeys.deleteItem, vars));
    },
  });

  for (const [key, send] of [
    [noteMutationKeys.uncheckAll, uncheckAllApi],
    [noteMutationKeys.deleteChecked, deleteCheckedApi],
  ] as const) {
    queued(key, {
      mutationFn: (noteId: string) => inOrder(noteId, () => send(noteId), 'items'),
      onMutate: (noteId: string) => {
        if (key === noteMutationKeys.deleteChecked) {
          dropTickedRows(noteId, noteNow(noteId)?.items ?? []);
        }
        apply(key, noteId);
      },
      onSuccess: (result: ItemsReplacedResult, noteId: string) =>
        ackItems(noteId, noteId, result.items, () => result.items),
      onError: (_e, noteId: string) => {
        if (neverMade(noteId)) return;
        saveFailedToast(() => refire(queryClient, key, noteId));
      },
    });
  }
}
