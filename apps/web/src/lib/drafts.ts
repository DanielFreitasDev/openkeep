import type {
  CreateNote,
  CreateNoteItem,
  InviteRole,
  NoteItem,
  PatchItemInput,
  SetReminder,
} from '@openkeep/shared';
import { comparePositions, contentHash } from '@openkeep/shared';
import { PAGE } from './page.js';

/**
 * Best-effort localStorage mirror of unsaved edits. Delivery belongs to the
 * mutation layer (and, when persisted, its outbox); the mirror only
 * guarantees the content survives a reload that outruns it — a failed
 * request, or a reload before a paused mutation reaches storage. Entries
 * clear on server ack and expire after 7 days.
 */

const NOTE_PREFIX = 'openkeep:draft:note:';
const UNMADE_PREFIX = 'openkeep:draft:unmade:';
/** The one place the composer's draft had up to version 1.61. */
const OLD_COMPOSER_KEY = 'openkeep:draft:composer';
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

interface DraftField {
  value: string;
  /** Client clock at the last keystroke — compared against the ack/send time. */
  at: number;
  /** The page (`PAGE`) it was typed in, which delivers it (`takeOver`). */
  page?: string;
  /**
   * `contentHash` of the server's value this edit was made on (DECISIONS #63).
   * A resend carries it so the server can tell a newer edit from another
   * device apart from the one this draft started from. Absent in drafts
   * written before it existed, which fall back to comparing timestamps.
   */
  base?: string;
  /** The text `base` was taken from, so the server can merge (DECISIONS #75). */
  baseText?: string;
}

export interface DraftItemRow {
  id: string | null;
  /** Client row key — doubles as a provisional item id when painting uncreated rows. */
  key: string;
  text: string;
  /** Rich form (COMP-02); absent in drafts written before it existed. */
  html?: string;
  checked: boolean;
  indent: 0 | 1;
  position: string;
}

interface Mirror {
  rows: DraftItemRow[];
  at: number;
  page?: string;
  /** Rows the server refused: only here do they read as they were left. */
  refused?: string[];
}

export interface NoteDraft {
  fields: Partial<Record<'title' | 'bodyHtml', DraftField>>;
  items?: Mirror;
  savedAt: number;
}

/** The pages a mirror's words were typed in; earlier versions did not say. */
export const pagesOf = (draft: NoteDraft | null) =>
  [draft?.fields.title, draft?.fields.bodyHtml, draft?.items].flatMap((part) =>
    part ? [part.page] : [],
  );

/** What a row goes by on the server, once it is there. */
export const rowId = ({ id, key }: Pick<DraftItemRow, 'id' | 'key'>): string => id ?? key;

/** What makes the server's copy of an item read as the row does. */
export function rowChanges(
  { id: _id, key: _key, ...row }: DraftItemRow,
  item: NoteItem,
): PatchItemInput {
  return Object.fromEntries(
    Object.entries(row).filter(
      ([field, value]) => value !== undefined && value !== item[field as keyof NoteItem],
    ),
  );
}

/** An invitation collected before the note exists. */
export interface DraftInvite {
  email: string;
  role: InviteRole;
}

/** Someone a draft will be shared with stands in its list of people under this id. */
export const invitedId = (email: string) => `invited:${email}`;
export const isInvited = (userId: string) => userId.startsWith('invited:');

/**
 * A note of this device that the server is not known to have: being composed,
 * on its way, or refused. Each stays under its own name until the server has it
 * or it is thrown away.
 */
export interface UnmadeNote {
  note: CreateNote & { id: string };
  labelIds: string[];
  /** They are writes of the outbox by now, which go by themselves. */
  labelsQueued?: boolean;
  /** These two can only be given to a note the server has. */
  reminder: SetReminder | null;
  invites: DraftInvite[];
  /** Where it was put meanwhile. */
  archived?: boolean;
  trashed?: boolean;
  /** The server has had it, and is only owed the rest: gone from there, it was deleted. */
  made?: boolean;
  /** The page (`PAGE`) that has it in hand: in its composer, or on the way to the server. */
  openIn?: string;
  savedAt: number;
}

let warned = false;

function safeSet(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    if (!warned) {
      warned = true;
      console.warn('draft mirror write failed', err);
    }
  }
}

function safeRead<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // best-effort
  }
}

export function readNoteDraft(noteId: string): NoteDraft | null {
  const draft = safeRead<NoteDraft>(NOTE_PREFIX + noteId);
  if (!draft || typeof draft.savedAt !== 'number' || typeof draft.fields !== 'object') return null;
  if (Date.now() - draft.savedAt > MAX_AGE_MS) {
    removeNoteDraft(noteId);
    return null;
  }
  return draft;
}

export function saveNoteDraftFields(
  noteId: string,
  patch: Record<string, unknown>,
  /** The stored value each field had before this edit (its base). */
  baseValues: Record<string, unknown> = {},
) {
  const now = Date.now();
  const draft: NoteDraft = readNoteDraft(noteId) ?? { fields: {}, savedAt: now };
  for (const field of ['title', 'bodyHtml'] as const) {
    const value = patch[field];
    if (typeof value !== 'string') continue;
    // A field already in the draft keeps the base it started from: every
    // keystroke since was made on top of that same server version.
    const existing = draft.fields[field];
    const baseValue = baseValues[field];
    const base =
      existing?.base ?? (typeof baseValue === 'string' ? contentHash(baseValue) : undefined);
    const baseText = existing
      ? existing.baseText
      : typeof baseValue === 'string'
        ? baseValue
        : undefined;
    draft.fields[field] = {
      ...{ value, at: now, page: PAGE },
      ...(base ? { base } : {}),
      ...(base && baseText !== undefined ? { baseText } : {}),
    };
  }
  draft.savedAt = now;
  safeSet(NOTE_PREFIX + noteId, draft);
}

export function saveNoteDraftItems(noteId: string, rows: DraftItemRow[]) {
  const now = Date.now();
  const draft: NoteDraft = readNoteDraft(noteId) ?? { fields: {}, savedAt: now };
  // Those the person has not deleted since.
  const refused = refusedIn(draft.items).filter(({ key }) => rows.some((row) => row.key === key));
  const unmade = new Set(refused.filter(({ id }) => id === null).map(({ key }) => key));
  draft.items = {
    // To the list a row the server never made may look like any other.
    rows: rows.map((row) => (unmade.has(row.key) ? { ...row, id: null } : row)),
    ...{ at: now, page: PAGE },
    ...(refused.length > 0 ? { refused: refused.map(rowId) } : {}),
  };
  draft.savedAt = now;
  safeSet(NOTE_PREFIX + noteId, draft);
}

/** The server refused to make a row (`unmade`), or to change it. */
export function markRefusedRow(noteId: string, itemId: string, { unmade = false } = {}) {
  unmarkRefusedRow(noteId, itemId);
  const draft = readNoteDraft(noteId);
  if (!draft?.items) return;
  const { rows, refused = [] } = draft.items;
  draft.items.refused = [...refused, itemId];
  if (unmade) {
    draft.items.rows = rows.map((row) =>
      rowId(row) === itemId ? { ...row, id: null, key: itemId } : row,
    );
  }
  safeSet(NOTE_PREFIX + noteId, draft);
}

/** It is about to be asked again. */
export function unmarkRefusedRow(noteId: string, itemId: string) {
  const draft = readNoteDraft(noteId);
  if (!draft?.items?.refused) return;
  draft.items.refused = draft.items.refused.filter((id) => id !== itemId);
  safeSet(NOTE_PREFIX + noteId, draft);
}

const refusedIn = ({ rows, refused = [] }: Mirror = { rows: [], at: 0 }): DraftItemRow[] =>
  rows.filter((row) => refused.includes(rowId(row)));

/** The rows the server refused, as they were left here: its copy says otherwise, or nothing. */
export const refusedRows = (noteId: string) => refusedIn(readNoteDraft(noteId)?.items);

/** Items as the server has them: a refused row that has got there since is not owed any more. */
export function settleRefusedRows(noteId: string, items: readonly NoteItem[]) {
  const draft = readNoteDraft(noteId);
  if (!draft?.items?.refused?.length) return;
  const { rows, refused } = draft.items;
  draft.items.refused = refused.filter((id) => {
    const item = items.find((i) => i.id === id);
    const row = rows.find((r) => rowId(r) === id);
    return !item || !row || Object.keys(rowChanges(row, item)).length > 0;
  });
  safeSet(NOTE_PREFIX + noteId, draft);
}

/**
 * The completed items are deleted from the note's card, where no open list
 * keeps the mirror up to date: those completed on the card, and of the ones the
 * server refused, which the card may not have, those completed here.
 */
export function dropTickedRows(noteId: string, onCard: readonly NoteItem[]) {
  const draft = readNoteDraft(noteId);
  if (!draft?.items) return;
  const { rows, refused } = draft.items;
  const ticked = new Map(onCard.map((item) => [item.id, item.checked]));
  const kept = rows.filter((row) => !(ticked.get(rowId(row)) ?? row.checked));
  draft.items.rows = kept;
  if (refused) draft.items.refused = refused.filter((id) => kept.some((r) => rowId(r) === id));
  safeSet(NOTE_PREFIX + noteId, draft);
}

/**
 * The list's writes have landed, and it now reads `items`: the mirror has
 * nothing left to give back, unless a row was refused or is being typed in.
 */
export function clearDeliveredItems(
  noteId: string,
  items: readonly { id: string; text: string }[],
) {
  const mirror = readNoteDraft(noteId)?.items;
  if (!mirror) return;
  const texts = new Map(items.map((item) => [item.id, item.text]));
  const waits = mirror.rows.some((row) => {
    const id = rowId(row);
    return mirror.refused?.includes(id) || (texts.get(id) ?? row.text) !== row.text;
  });
  if (!waits) clearDraftItems(noteId);
}

/**
 * Drop mirrored fields the server acked. A field typed again after the send
 * (`at > sentAt` and a different value) stays — it is still unsaved.
 */
export function clearAckedDraftFields(
  noteId: string,
  patch: Record<string, unknown>,
  sentAt: number,
  /** What the server holds after the ack: the new base of a field typed again since. */
  acked?: Partial<Record<'title' | 'bodyHtml', string>>,
) {
  const draft = readNoteDraft(noteId);
  if (!draft) return;
  for (const field of ['title', 'bodyHtml'] as const) {
    const entry = draft.fields[field];
    if (!entry || !(field in patch)) continue;
    if (entry.value === patch[field] || entry.at <= sentAt) delete draft.fields[field];
    else if (typeof acked?.[field] === 'string') {
      entry.base = contentHash(acked[field]);
      entry.baseText = acked[field];
    }
  }
  persistOrDrop(noteId, draft);
}

/**
 * Forget mirrored fields outright, whatever they hold: the server has merged
 * them with another device's text (DECISIONS #75), or a conversion has moved
 * them to where they are now.
 */
export function dropDraftFields(noteId: string, fields: readonly ('title' | 'bodyHtml')[]) {
  const draft = readNoteDraft(noteId);
  if (!draft) return;
  for (const field of fields) delete draft.fields[field];
  persistOrDrop(noteId, draft);
}

/** Every mirror this browser holds, notes and composer alike (sign-out). */
export function clearAllDrafts() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith('openkeep:draft:')) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // best-effort
  }
}

export function clearDraftItems(noteId: string) {
  const draft = readNoteDraft(noteId);
  if (!draft) return;
  draft.items = undefined;
  persistOrDrop(noteId, draft);
}

function persistOrDrop(noteId: string, draft: NoteDraft) {
  if (Object.keys(draft.fields).length === 0 && !draft.items) removeNoteDraft(noteId);
  else safeSet(NOTE_PREFIX + noteId, draft);
}

export function removeNoteDraft(noteId: string) {
  safeRemove(NOTE_PREFIX + noteId);
}

export const listNoteDraftIds = () => idsUnder(NOTE_PREFIX);

/** The notes with words here that the server does not have, though it may have been asked. */
export const listUndeliveredIds = () =>
  listNoteDraftIds().filter((id) => {
    const { fields, items } = readNoteDraft(id) ?? { fields: {} };
    return (
      // Typed and taken back, a text is again the one it was written on.
      Object.values(fields).some(({ value, base }) => contentHash(value) !== base) ||
      (items?.refused?.length ?? 0) > 0
    );
  });

function idsUnder(prefix: string): string[] {
  const ids: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) ids.push(key.slice(prefix.length));
    }
  } catch {
    // best-effort
  }
  return ids;
}

// ------------------------------------------------- notes still to be made

export function readUnmade(noteId: string): UnmadeNote | null {
  const unmade = safeRead<UnmadeNote>(UNMADE_PREFIX + noteId);
  if (!unmade || typeof unmade.savedAt !== 'number' || !unmade.note?.id) return null;
  if (Date.now() - unmade.savedAt > MAX_AGE_MS) {
    dropUnmade(noteId);
    return null;
  }
  return unmade;
}

/** `savedAt` is given when nothing was written in the note since. */
export function saveUnmade(unmade: Omit<UnmadeNote, 'savedAt'> & { savedAt?: number }) {
  safeSet(UNMADE_PREFIX + unmade.note.id, { savedAt: Date.now(), ...unmade });
}

/** Something about it other than its words. One that is made and was given everything is forgotten. */
export function patchUnmade(noteId: string, patch: Partial<Omit<UnmadeNote, 'note' | 'savedAt'>>) {
  const unmade = readUnmade(noteId);
  if (!unmade) return;
  const next = { ...unmade, ...patch };
  if (next.made && !isOwedMore(next)) dropUnmade(noteId);
  else saveUnmade(next);
}

/** The server has the note and all that goes with it, or it was thrown away. */
export function dropUnmade(noteId: string) {
  safeRemove(UNMADE_PREFIX + noteId);
}

/** Whether there is more to give to the note once the server has it. */
const isOwedMore = ({ labelIds, labelsQueued, reminder, invites }: UnmadeNote): boolean =>
  reminder !== null || invites.length > 0 || (!labelsQueued && labelIds.length > 0);

export function listUnmadeIds(): string[] {
  // What an earlier version left in the composer is a note like the others.
  const old = safeRead<UnmadeNote>(OLD_COMPOSER_KEY);
  if (old?.note?.id) {
    // Before view-only sharing the invitations were bare addresses, of editors.
    const invites = (old.invites ?? []).map((invite) =>
      typeof invite === 'string' ? { email: invite, role: 'collaborator' as const } : invite,
    );
    saveUnmade({ ...old, invites });
  }
  safeRemove(OLD_COMPOSER_KEY);
  return idsUnder(UNMADE_PREFIX);
}

/** A mirror's words, for a note that is still to be made. */
export const wordsOf = ({ fields, items }: NoteDraft): Partial<CreateNote> => ({
  ...(fields.title ? { title: fields.title.value } : {}),
  ...(fields.bodyHtml ? { bodyHtml: fields.bodyHtml.value } : {}),
  ...(items ? { items: asNewItems(items.rows.map((row) => ({ ...row, id: rowId(row) }))) } : {}),
});

/** A list's items as the making of a note names them: in their order, without its places. */
export const asNewItems = (
  items: readonly (Omit<NoteItem, 'html'> & { html?: string })[],
): CreateNoteItem[] =>
  [...items]
    .sort(comparePositions)
    .map(({ id, text, html = '', checked, indent }) => ({ id, text, html, checked, indent }));
