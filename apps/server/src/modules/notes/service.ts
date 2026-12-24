import type {
  Collaborator,
  ContentField,
  ConvertNote,
  CreateNote,
  FullNote,
  KeepSharee,
  LinkPreview,
  NoteContentResult,
  NoteLockResult,
  NoteStateResult,
  NoteVersionMeta,
  PatchNoteContent,
  PatchNoteState,
} from '@openkeep/shared';
import {
  bodyHtmlToItems,
  comparePositions,
  contentHash,
  hasWebLink,
  idsOfLines,
  itemsToText,
  itemToMarkdown,
  LIMITS,
  mergeText,
  noteToMarkdown,
  positionBefore,
  positionsBetween,
  previewUrls,
  textToItems,
} from '@openkeep/shared';
import { and, asc, desc, eq, exists, inArray, isNotNull, lt, min, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { attachments as attachmentsTable } from '../../db/schema/attachments.js';
import { user as userTable } from '../../db/schema/auth.js';
import { labels as labelsTable, noteLabels } from '../../db/schema/labels.js';
import type { VersionItem } from '../../db/schema/notes.js';
import {
  noteItems,
  noteKeepSharees,
  noteMembers,
  notes,
  noteVersions,
} from '../../db/schema/notes.js';
import { reminders as remindersTable } from '../../db/schema/reminders.js';
import { userSettings } from '../../db/schema/settings.js';
import { errors } from '../../lib/errors.js';
import {
  htmlToMarkdown,
  htmlToPlainText,
  renderMarkdown,
  sanitizeNoteHtml,
} from '../../lib/sanitize.js';
import type { Storage } from '../../lib/storage.js';
import type { QuotaOpts } from '../attachments/service.js';
import {
  attachmentColumns,
  attachmentKeysForNotes,
  copyAttachments,
  toAttachmentDto,
  unlinkAttachmentFiles,
} from '../attachments/service.js';
import { itemContent, toItemDto } from '../items/content.js';
import { resolveLabelPathToIds } from '../labels/service.js';
import { knownPreviews } from '../link-preview/service.js';
import { toReminderDto } from '../reminders/service.js';
import type { MembershipRow, NoteRow } from './access.js';
import { assertNoteAccess, assertNotTrashed, isRedacted } from './access.js';

type ItemRow = typeof noteItems.$inferSelect;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * A version snapshot marks an "editing session" boundary: this much idle time
 * (no edits at all) between two edits starts a new session, so reopening a note
 * later and typing again lands in the history as its own entry.
 */
const SESSION_BOUNDARY_MS = 30 * 1000;

const CONTENT_FIELDS: readonly ContentField[] = ['title', 'bodyHtml'];

/** Drizzle wraps pg errors; the SQLSTATE lives on the cause chain. */
function isUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; depth < 4 && cur instanceof Error; depth++) {
    if ((cur as { code?: string }).code === '23505') return true;
    cur = cur.cause;
  }
  return false;
}

// ---------------------------------------------------------------- assembly

type AttachmentRow = typeof attachmentsTable.$inferSelect;
type ReminderRow = typeof remindersTable.$inferSelect;

/**
 * The one place a note becomes a DTO — and therefore the one place a
 * protected note is emptied out. What survives redaction is what the board
 * needs to draw a locked card in the right place: colour, background, pin,
 * position, labels, the reminder's timing (never its note's words) and who
 * shares it. Everything the note SAYS — title, body, checklist, attachments —
 * leaves as if the note were blank.
 *
 * `reveal` is the escape hatch for the account's own export, which is a
 * backup rather than a view; it defaults to what this request is allowed to
 * see, so forgetting it hides content instead of leaking it.
 */
function toFullNote(
  note: NoteRow,
  member: MembershipRow,
  items: ItemRow[],
  labelIds: string[] = [],
  attachmentRows: AttachmentRow[] = [],
  reminder: ReminderRow | null = null,
  collaborators: Collaborator[] = [],
  reveal = false,
  keepSharees: KeepSharee[] = [],
  linkPreviews: LinkPreview[] = [],
): FullNote {
  const redact = !reveal && isRedacted(member);
  return {
    id: note.id,
    type: note.type as FullNote['type'],
    title: redact ? '' : note.title,
    bodyHtml: redact ? '' : note.bodyHtml,
    hasLinks: redact
      ? false
      : note.hasLinks || hasWebLink([note.bodyText, ...items.map((i) => i.text)].join('\n')),
    hiddenLinks: redact ? [] : note.hiddenLinks,
    hiddenThings: redact ? [] : note.hiddenThings,
    ...(redact || linkPreviews.length === 0 ? {} : { linkPreviews }),
    items: redact ? [] : items.map(toItemDto),
    labelIds,
    attachments: redact ? [] : attachmentRows.map(toAttachmentDto),
    reminder: reminder ? toReminderDto(reminder) : null,
    collaborators,
    // Owner only, and not on a curtained card: it names people outside the note.
    ...(member.role === 'owner' && !redact && keepSharees.length > 0 ? { keepSharees } : {}),
    role: member.role as FullNote['role'],
    pinned: member.pinned,
    archived: member.archived,
    isTemplate: member.isTemplate,
    locked: member.locked,
    color: member.color as FullNote['color'],
    background: member.background as FullNote['background'],
    completedCollapsed: member.completedCollapsed,
    position: member.position,
    pendingShareAt: member.pendingShareAt ? member.pendingShareAt.toISOString() : null,
    trashedAt: note.trashedAt ? note.trashedAt.toISOString() : null,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
  };
}

async function loadItems(db: Db | Tx, noteIds: string[]): Promise<Map<string, ItemRow[]>> {
  const map = new Map<string, ItemRow[]>();
  if (noteIds.length === 0) return map;
  const rows = await db
    .select()
    .from(noteItems)
    .where(inArray(noteItems.noteId, noteIds))
    .orderBy(asc(noteItems.position), asc(noteItems.id));
  for (const row of rows) {
    const list = map.get(row.noteId);
    if (list) list.push(row);
    else map.set(row.noteId, [row]);
  }
  return map;
}

async function loadLabelIds(
  db: Db | Tx,
  userId: string,
  noteIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (noteIds.length === 0) return map;
  const rows = await db
    .select({ noteId: noteLabels.noteId, labelId: noteLabels.labelId })
    .from(noteLabels)
    .where(and(eq(noteLabels.userId, userId), inArray(noteLabels.noteId, noteIds)));
  for (const row of rows) {
    const list = map.get(row.noteId);
    if (list) list.push(row.labelId);
    else map.set(row.noteId, [row.labelId]);
  }
  return map;
}

async function loadAttachments(
  db: Db | Tx,
  noteIds: string[],
): Promise<Map<string, AttachmentRow[]>> {
  const map = new Map<string, AttachmentRow[]>();
  if (noteIds.length === 0) return map;
  const rows = await db
    .select(attachmentColumns)
    .from(attachmentsTable)
    .where(inArray(attachmentsTable.noteId, noteIds))
    .orderBy(asc(attachmentsTable.createdAt), asc(attachmentsTable.id));
  for (const row of rows) {
    const list = map.get(row.noteId);
    if (list) list.push(row);
    else map.set(row.noteId, [row]);
  }
  return map;
}

async function loadCollaborators(
  db: Db | Tx,
  noteIds: string[],
): Promise<Map<string, Collaborator[]>> {
  const map = new Map<string, Collaborator[]>();
  if (noteIds.length === 0) return map;
  const rows = await db
    .select({
      noteId: noteMembers.noteId,
      userId: noteMembers.userId,
      role: noteMembers.role,
      email: userTable.email,
      name: userTable.name,
    })
    .from(noteMembers)
    .innerJoin(userTable, eq(userTable.id, noteMembers.userId))
    .where(inArray(noteMembers.noteId, noteIds));
  for (const row of rows) {
    const c: Collaborator = {
      userId: row.userId,
      email: row.email,
      name: row.name,
      role: row.role as Collaborator['role'],
    };
    const list = map.get(row.noteId);
    if (list) list.push(c);
    else map.set(row.noteId, [c]);
  }
  return map;
}

/** Who Keep had each note shared with — asked only for the notes this user owns. */
async function loadKeepSharees(db: Db | Tx, noteIds: string[]): Promise<Map<string, KeepSharee[]>> {
  const map = new Map<string, KeepSharee[]>();
  if (noteIds.length === 0) return map;
  const found = await db
    .select({
      noteId: noteKeepSharees.noteId,
      email: noteKeepSharees.email,
      type: noteKeepSharees.keepType,
    })
    .from(noteKeepSharees)
    .where(inArray(noteKeepSharees.noteId, noteIds))
    .orderBy(asc(noteKeepSharees.createdAt), asc(noteKeepSharees.email));
  for (const row of found) {
    const list = map.get(row.noteId);
    const sharee = { email: row.email, type: row.type };
    if (list) list.push(sharee);
    else map.set(row.noteId, [sharee]);
  }
  return map;
}

/** The previews this server already has for each note's addresses, in the note's order. */
async function loadLinkPreviews(
  db: Db | Tx,
  userId: string,
  rows: { note: NoteRow; items: ItemRow[] }[],
): Promise<Map<string, LinkPreview[]>> {
  const urls = new Map(
    rows.map(({ note, items }) => [note.id, previewUrls(note.bodyText, items, note.hiddenLinks)]),
  );
  const known = await knownPreviews(db, userId, [...urls.values()].flat());
  return new Map(
    [...urls].map(([noteId, mine]) => [noteId, mine.flatMap((url) => known.get(url) ?? [])]),
  );
}

async function loadReminders(
  db: Db | Tx,
  userId: string,
  noteIds: string[],
): Promise<Map<string, ReminderRow>> {
  const map = new Map<string, ReminderRow>();
  if (noteIds.length === 0) return map;
  const rows = await db
    .select()
    .from(remindersTable)
    .where(and(eq(remindersTable.userId, userId), inArray(remindersTable.noteId, noteIds)));
  for (const row of rows) map.set(row.noteId, row);
  return map;
}

/**
 * `allowLocked` because the DTO this returns is already redacted: reading a
 * protected note has to answer with the locked card, not with a 423 — that is
 * how the board draws it and how a `?note=` deep link knows to ask for the
 * password instead of showing "not found".
 */
async function loadFullNote(db: Db | Tx, userId: string, noteId: string): Promise<FullNote> {
  const { member, note } = await assertNoteAccess(db as Db, userId, noteId, 'member', {
    allowLocked: true,
  });
  const items = (await loadItems(db, [noteId])).get(noteId) ?? [];
  const labelIds = (await loadLabelIds(db, userId, [noteId])).get(noteId) ?? [];
  const atts = (await loadAttachments(db, [noteId])).get(noteId) ?? [];
  const rem = (await loadReminders(db, userId, [noteId])).get(noteId) ?? null;
  const collabs = (await loadCollaborators(db, [noteId])).get(noteId) ?? [];
  const sharees =
    member.role === 'owner' ? ((await loadKeepSharees(db, [noteId])).get(noteId) ?? []) : [];
  const previews = (await loadLinkPreviews(db, userId, [{ note, items }])).get(noteId) ?? [];
  return toFullNote(note, member, items, labelIds, atts, rem, collabs, false, sharees, previews);
}

/** Single FullNote for a user; 404 (no oracle) when they have no membership. */
export async function getNote(db: Db, userId: string, noteId: string): Promise<FullNote> {
  return loadFullNote(db, userId, noteId);
}

/** Single FullNote for a user, or null when they have no membership. */
export async function assembleForUser(
  db: Db,
  userId: string,
  noteId: string,
): Promise<FullNote | null> {
  try {
    return await loadFullNote(db, userId, noteId);
  } catch {
    return null;
  }
}

/** Shared assembly for search & list: FullNotes for a set of note ids. */
export async function assembleFullNotes(
  db: Db,
  userId: string,
  rows: { member: MembershipRow; note: NoteRow }[],
  reveal = false,
): Promise<FullNote[]> {
  const ids = rows.map((r) => r.note.id);
  const itemsByNote = await loadItems(db, ids);
  const labelsByNote = await loadLabelIds(db, userId, ids);
  const attsByNote = await loadAttachments(db, ids);
  const remByNote = await loadReminders(db, userId, ids);
  const collabsByNote = await loadCollaborators(db, ids);
  const shareesByNote = await loadKeepSharees(
    db,
    rows.filter((r) => r.member.role === 'owner').map((r) => r.note.id),
  );
  const previewsByNote = await loadLinkPreviews(
    db,
    userId,
    rows.map(({ note }) => ({ note, items: itemsByNote.get(note.id) ?? [] })),
  );
  return rows.map(({ member, note }) =>
    toFullNote(
      note,
      member,
      itemsByNote.get(note.id) ?? [],
      labelsByNote.get(note.id) ?? [],
      attsByNote.get(note.id) ?? [],
      remByNote.get(note.id) ?? null,
      collabsByNote.get(note.id) ?? [],
      reveal,
      shareesByNote.get(note.id) ?? [],
      previewsByNote.get(note.id) ?? [],
    ),
  );
}

/** The whole corpus (active + archived + trashed + templates) — one batched select per table. */
export async function listNotes(
  db: Db,
  userId: string,
  view?: 'active' | 'archived' | 'trash' | 'templates',
  label?: string,
  /** Only the account's own export sets this — see toFullNote. */
  reveal = false,
): Promise<FullNote[]> {
  const conditions = [eq(noteMembers.userId, userId)];
  if (label) {
    // A label path stands for its whole subtree: asking for `Work` hands back
    // what is filed under `Work/Clients/ACME` too. An unknown path resolves to
    // no ids, and the `false` keeps that an empty result rather than everything.
    const ids = await resolveLabelPathToIds(db, userId, label);
    conditions.push(
      ids.length === 0
        ? sql`false`
        : exists(
            db
              .select({ one: sql`1` })
              .from(noteLabels)
              .where(
                and(
                  eq(noteLabels.noteId, noteMembers.noteId),
                  eq(noteLabels.userId, userId),
                  inArray(noteLabels.labelId, ids),
                ),
              ),
          ),
    );
  }
  const rows = await db
    .select({ member: noteMembers, note: notes })
    .from(noteMembers)
    .innerJoin(notes, eq(notes.id, noteMembers.noteId))
    .where(and(...conditions));

  const filtered = rows.filter(({ member, note }) => {
    const trashed = note.trashedAt !== null;
    // Keep parity: only the owner sees a trashed shared note (in their trash).
    if (trashed && member.role !== 'owner') return false;
    // A template is a bucket of its own: it leaves the board (and the archive)
    // the moment it becomes one, and the trash still wins over both.
    if (view === 'trash') return trashed;
    if (view === 'templates') return !trashed && member.isTemplate;
    if (view === 'archived') return !trashed && !member.isTemplate && member.archived;
    if (view === 'active') return !trashed && !member.isTemplate && !member.archived;
    return true;
  });

  return (await assembleFullNotes(db, userId, filtered, reveal)).sort(comparePositions);
}

// ---------------------------------------------------------------- helpers

function deriveContent(
  bodyHtmlRaw: string,
  // What a body over the limit becomes: a 400 for text somebody typed, but a
  // merge overflows through no fault of the request, so it passes its own 409.
  tooLong: (length: number) => Error = () =>
    errors.badRequest(`Note text cannot exceed ${LIMITS.noteBodyTextMax} characters`),
): {
  bodyHtml: string;
  bodyText: string;
  hasLinks: boolean;
} {
  const bodyHtml = sanitizeNoteHtml(bodyHtmlRaw);
  const bodyText = htmlToPlainText(bodyHtml);
  if (bodyText.length > LIMITS.noteBodyTextMax) throw tooLong(bodyText.length);
  return { bodyHtml, bodyText, hasLinks: hasWebLink(bodyText) };
}

/** Globally-smallest position for this user → note appears at the top of its section. */
async function topPosition(db: Db | Tx, userId: string): Promise<string> {
  const [row] = await db
    .select({ min: min(noteMembers.position) })
    .from(noteMembers)
    .where(eq(noteMembers.userId, userId));
  return positionBefore(row?.min ?? null);
}

/**
 * The same, kept for this transaction alone: notes that move at the same time
 * would read the same top and end up in one place, and nothing can be dropped
 * between two of those. For a transaction that is over in a moment, because the
 * person's other notes wait for it.
 */
async function claimTopPosition(tx: Tx, userId: string): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`board:${userId}`}, 0))`);
  return topPosition(tx, userId);
}

/**
 * What a version keeps of each item. `html` only when the item is formatted:
 * a plain item's entry stays exactly what snapshots always held, so a note
 * with no formatting never looks different from its older versions.
 */
function versionItems(
  note: NoteRow,
  items: (Pick<ItemRow, 'text' | 'checked' | 'indent'> & { html?: string })[],
): VersionItem[] | null {
  if (note.type !== 'list') return null;
  return items.map((i) => ({
    text: i.text,
    ...(i.html ? { html: i.html } : {}),
    checked: i.checked,
    indent: i.indent,
  }));
}

/** As they were filed: an imported note's first version may be years old. */
const newestVersionFirst = desc(noteVersions.id);

/** What a version keeps of a note. */
const versionContent = (
  note: NoteRow,
  items: (Pick<ItemRow, 'text' | 'checked' | 'indent'> & { html?: string })[],
) => ({ title: note.title, bodyText: versionBody(note), items: versionItems(note, items) });

/** Files a state of the note, under who wrote it and when unless told otherwise. */
export async function snapshotVersion(
  tx: Tx,
  note: NoteRow,
  items: (Pick<ItemRow, 'text' | 'checked' | 'indent'> & { html?: string })[],
  written = { createdBy: note.lastEditedBy, createdAt: note.updatedAt },
): Promise<void> {
  await tx
    .insert(noteVersions)
    .values({ noteId: note.id, ...versionContent(note, items), ...written });
  // Prune beyond the cap (oldest first).
  const excess = await tx
    .select({ id: noteVersions.id })
    .from(noteVersions)
    .where(eq(noteVersions.noteId, note.id))
    .orderBy(newestVersionFirst)
    .offset(LIMITS.versionsPerNoteMax);
  if (excess.length > 0) {
    await tx.delete(noteVersions).where(
      inArray(
        noteVersions.id,
        excess.map((e) => e.id),
      ),
    );
  }
}

/**
 * What a version stores for the body: markdown, not plain text.
 *
 * Snapshots used to keep `bodyText`, so restoring a formatted note handed back
 * flat paragraphs — the history quietly destroyed the formatting it was meant
 * to protect. Markdown is the note vocabulary written down, so a restore is
 * lossless, and the stored text stays readable in the download.
 */
function versionBody(note: NoteRow): string {
  // A list's body is empty unless it is a mixed note (DECISIONS #72), whose
  // text is versioned exactly like a text note's.
  return note.bodyHtml === '' ? '' : htmlToMarkdown(note.bodyHtml);
}

/** Two snapshots are the same version when title, body and items all match. */
function sameContent(
  a: { title: string; bodyText: string; items: VersionItem[] | null },
  b: { title: string; bodyText: string; items: VersionItem[] | null },
): boolean {
  return (
    a.title === b.title &&
    a.bodyText === b.bodyText &&
    JSON.stringify(a.items ?? null) === JSON.stringify(b.items ?? null)
  );
}

/**
 * Session-boundary capture: snapshot the pre-edit state when a new "session"
 * starts — the note has been idle for a while, another collaborator took over,
 * or nothing has ever been captured for it (so the first edit preserves the
 * note as it was created). Snapshots identical to the newest one are skipped,
 * which is what keeps the 500 ms autosave from filling the history with noise.
 */
export async function maybeSnapshot(
  tx: Tx,
  note: NoteRow,
  byUserId: string,
  opts: { force?: boolean } = {},
): Promise<void> {
  const items = (await loadItems(tx, [note.id])).get(note.id) ?? [];
  const candidate = versionContent(note, items);
  const isEmpty =
    candidate.title === '' &&
    candidate.bodyText === '' &&
    !candidate.items?.some((i) => i.text !== '');
  if (isEmpty) return;

  const [newest] = await tx
    .select({
      title: noteVersions.title,
      bodyText: noteVersions.bodyText,
      items: noteVersions.items,
    })
    .from(noteVersions)
    .where(eq(noteVersions.noteId, note.id))
    .orderBy(newestVersionFirst)
    .limit(1);

  if (newest && sameContent(newest, candidate)) return;

  const stale = Date.now() - note.updatedAt.getTime() > SESSION_BOUNDARY_MS;
  const editorChanged = note.lastEditedBy !== null && note.lastEditedBy !== byUserId;
  if (!opts.force && newest && !stale && !editorChanged) return;

  await snapshotVersion(tx, note, items);
}

const newItem = (item: CreateNote['items'][number]) => ({
  id: item.id,
  ...(itemContent(item) ?? { text: '', html: '' }),
  checked: item.checked,
  indent: item.indent,
});

/** The first items of a list, in their order; one may come with the id its device gave it. */
async function insertItems(
  tx: Tx,
  noteId: string,
  items: readonly {
    id?: string | undefined;
    text: string;
    html: string;
    checked: boolean;
    indent: number;
  }[],
): Promise<ItemRow[]> {
  if (items.length === 0) return [];
  const positions = positionsBetween(null, null, items.length);
  try {
    return await tx
      .insert(noteItems)
      .values(
        items.map(({ id, ...item }, i) => ({
          ...(id ? { id } : {}),
          ...item,
          noteId,
          position: positions[i]!,
        })),
      )
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw errors.conflict('conflict', 'An item with this id already exists');
    }
    throw err;
  }
}

// ---------------------------------------------------------------- mutations

export async function createNote(db: Db, userId: string, input: CreateNote): Promise<FullNote> {
  const { bodyHtml, bodyText, hasLinks } = deriveContent(input.bodyHtml);

  return db.transaction(async (tx) => {
    const position = await claimTopPosition(tx, userId);
    let noteRow: NoteRow;
    try {
      const inserted = await tx
        .insert(notes)
        .values({
          ...(input.id ? { id: input.id } : {}),
          ownerId: userId,
          type: input.type,
          title: input.title,
          bodyHtml,
          bodyText,
          hasLinks,
          ...(input.hiddenLinks ? { hiddenLinks: input.hiddenLinks } : {}),
          lastEditedBy: userId,
        })
        .returning();
      noteRow = inserted[0]!;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw errors.conflict('conflict', 'A note with this id already exists');
      }
      throw err;
    }

    const [memberRow] = await tx
      .insert(noteMembers)
      .values({
        noteId: noteRow.id,
        userId,
        role: 'owner',
        pinned: input.pinned,
        color: input.color,
        background: input.background,
        completedCollapsed: input.completedCollapsed,
        position,
      })
      .returning();

    const itemRows = await insertItems(tx, noteRow.id, input.items.map(newItem));

    const selfCollabs = (await loadCollaborators(tx, [noteRow.id])).get(noteRow.id) ?? [];
    return toFullNote(noteRow, memberRow!, itemRows, [], [], null, selfCollabs);
  });
}

export async function patchNoteContent(
  db: Db,
  userId: string,
  noteId: string,
  patch: PatchNoteContent,
): Promise<NoteContentResult> {
  return db.transaction(async (tx) => {
    const access = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    let note = access.note;
    assertNotTrashed(note);

    const incoming: Partial<Record<ContentField, string>> = {};
    let derived: ReturnType<typeof deriveContent> | null = null;
    if (patch.title !== undefined) incoming.title = patch.title;
    if (patch.bodyHtml !== undefined) {
      derived = deriveContent(patch.bodyHtml);
      incoming.bodyHtml = derived.bodyHtml;
    }

    // Offline writes carry the server version they were made on. When the
    // server has moved since, the device's edit is merged into what is there
    // (DECISIONS #75, Keep's observed rule): different parts both apply, the
    // same part keeps both texts, the device's first.
    const merged: ContentField[] = [];
    if (patch.base && Object.keys(patch.base).length > 0) {
      // Compare-and-set: hold the row so a write landing between the check
      // and the update cannot slip past it.
      const [current] = await tx.select().from(notes).where(eq(notes.id, noteId)).for('update');
      if (current) note = current;
      for (const field of CONTENT_FIELDS) {
        const base = patch.base[field];
        const value = incoming[field];
        if (base === undefined || value === undefined) continue;
        // Already there (a replay, or both devices typed the same thing).
        if (note[field] === value) continue;
        if (contentHash(note[field]) === base) continue;
        // The base text, when it is the one the hash names; otherwise (an
        // older client) nothing is known in common and both texts are kept.
        const sentBase = patch.baseText?.[field];
        const baseText =
          sentBase !== undefined && contentHash(sentBase) === base
            ? field === 'bodyHtml'
              ? deriveContent(sentBase).bodyHtml
              : sentBase
            : '';
        const result = mergeText(baseText, note[field], value);
        incoming[field] = result.text;
        merged.push(field);
      }
    }

    if (merged.length > 0) {
      // Version history keeps both states the merge started from: what the
      // server had, then the device's own version, before the merged text.
      await maybeSnapshot(tx, note, userId, { force: true });
      const items = (await loadItems(tx, [note.id])).get(note.id) ?? [];
      await snapshotVersion(
        tx,
        {
          ...note,
          title: merged.includes('title') ? (patch.title ?? note.title) : note.title,
          bodyHtml: merged.includes('bodyHtml')
            ? (derived?.bodyHtml ?? note.bodyHtml)
            : note.bodyHtml,
        },
        items,
        { createdBy: userId, createdAt: new Date() },
      );
      if (merged.includes('bodyHtml') && incoming.bodyHtml !== undefined) {
        try {
          derived = deriveContent(incoming.bodyHtml);
        } catch {
          // Both texts together are past the length limit: the server's stays
          // live, and the device's is the version just filed above.
          derived = null;
        }
      }
    } else if (Object.keys(incoming).length > 0) {
      await maybeSnapshot(tx, note, userId);
    }

    const update: Partial<typeof notes.$inferInsert> = {};
    if (patch.hiddenLinks) update.hiddenLinks = patch.hiddenLinks;
    if (patch.hiddenThings) update.hiddenThings = patch.hiddenThings;
    if (incoming.title !== undefined) update.title = incoming.title.slice(0, LIMITS.noteTitleMax);
    if (derived) Object.assign(update, derived);

    const [updated] = await tx
      .update(notes)
      .set({
        ...update,
        // To wave a preview or a category away is no edit of the note: it keeps
        // its date, and the version filed next the name of who wrote it.
        ...(Object.keys(incoming).length > 0
          ? { lastEditedBy: userId }
          : { updatedAt: sql`${notes.updatedAt}` }),
      })
      .where(eq(notes.id, noteId))
      .returning();
    const u = updated!;
    return {
      id: u.id,
      title: u.title,
      bodyHtml: u.bodyHtml,
      hasLinks: u.hasLinks,
      hiddenLinks: u.hiddenLinks,
      hiddenThings: u.hiddenThings,
      updatedAt: u.updatedAt.toISOString(),
      ...(merged.length > 0 ? { merged } : {}),
    };
  });
}

/**
 * A note that is pinned, unpinned, archived or taken out of the archive goes to
 * the top of where it lands (Keep), unless the request says where it goes: a
 * drag, or an Undo that puts it back.
 */
export async function patchNoteState(
  db: Db,
  userId: string,
  noteId: string,
  patch: PatchNoteState,
): Promise<NoteStateResult> {
  // `allowLocked`: none of this is content. A protected note still has a card
  // on the board, and pinning it, colouring it, archiving it or dragging it
  // somewhere else says nothing about what it holds.
  const { note, member } = await assertNoteAccess(db, userId, noteId, 'member', {
    allowLocked: true,
  });
  // Folding the completed items is a way to look at a note, not an edit of it:
  // one in the trash folds too.
  const { completedCollapsed: _, ...edits } = patch;
  if (Object.keys(edits).length > 0) assertNotTrashed(note);

  const moves = (['pinned', 'archived'] as const).some(
    (flag) => patch[flag] !== undefined && patch[flag] !== member[flag],
  );
  const [updated] = await db.transaction(async (tx) => {
    const position = patch.position ?? (moves ? await claimTopPosition(tx, userId) : undefined);
    return tx
      .update(noteMembers)
      .set({ ...patch, position })
      .where(and(eq(noteMembers.noteId, noteId), eq(noteMembers.userId, userId)))
      .returning();
  });
  const m = updated!;
  return {
    id: noteId,
    pinned: m.pinned,
    archived: m.archived,
    isTemplate: m.isTemplate,
    color: m.color as NoteStateResult['color'],
    background: m.background as NoteStateResult['background'],
    completedCollapsed: m.completedCollapsed,
    position: m.position,
    pendingShareAt: m.pendingShareAt ? m.pendingShareAt.toISOString() : null,
  };
}

export async function trashNote(db: Db, userId: string, noteId: string): Promise<FullNote> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'owner');
    if (note.trashedAt === null) {
      await tx.update(notes).set({ trashedAt: new Date() }).where(eq(notes.id, noteId));
      // Keep parity: trashing unpins for everyone; restore goes to OTHERS.
      await tx.update(noteMembers).set({ pinned: false }).where(eq(noteMembers.noteId, noteId));
    }
    return loadFullNote(tx, userId, noteId);
  });
}

export async function restoreNote(db: Db, userId: string, noteId: string): Promise<FullNote> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'owner');
    if (note.trashedAt !== null) {
      await tx.update(notes).set({ trashedAt: null }).where(eq(notes.id, noteId));
      // Back at the top (Keep); on the boards it is shared with, where it was.
      await tx
        .update(noteMembers)
        .set({ position: await claimTopPosition(tx, userId) })
        .where(and(eq(noteMembers.noteId, noteId), eq(noteMembers.userId, userId)));
    }
    return loadFullNote(tx, userId, noteId);
  });
}

export async function deleteNoteForever(
  db: Db,
  userId: string,
  noteId: string,
  storage?: Storage,
): Promise<void> {
  const { note } = await assertNoteAccess(db, userId, noteId, 'owner');
  if (note.trashedAt === null) {
    throw errors.conflict('conflict', 'Only trashed notes can be deleted forever');
  }
  const keys = await attachmentKeysForNotes(db, [noteId]);
  await db.delete(notes).where(eq(notes.id, noteId));
  if (storage) await unlinkAttachmentFiles(storage, keys);
}

/**
 * Deletes for good what my trash holds, or what it holds of `ids`. Answers with
 * the notes that are gone and everyone who was on each.
 */
export async function emptyTrash(
  db: Db,
  userId: string,
  { ids, storage }: { ids?: string[] | undefined; storage?: Storage } = {},
): Promise<Map<string, string[]>> {
  const { members, keys } = await db.transaction(async (tx) => {
    const trashed = await tx
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(eq(notes.ownerId, userId), isNotNull(notes.trashedAt), ids && inArray(notes.id, ids)),
      )
      // One that is being put back at this moment is either put back or deleted.
      .for('update');
    const gone = trashed.map((r) => r.id);
    const members = new Map(gone.map((id): [string, string[]] => [id, []]));
    if (gone.length === 0) return { members, keys: [] };
    const rows = await tx
      .select({ noteId: noteMembers.noteId, userId: noteMembers.userId })
      .from(noteMembers)
      .where(inArray(noteMembers.noteId, gone));
    for (const row of rows) members.get(row.noteId)?.push(row.userId);
    const keys = await attachmentKeysForNotes(tx, gone);
    await tx.delete(notes).where(inArray(notes.id, gone));
    return { members, keys };
  });
  if (storage) await unlinkAttachmentFiles(storage, keys);
  return members;
}

/** The two halves of "my notes": the ones I own and the ones shared with me. */
export async function noteIdsByRole(
  db: Db,
  userId: string,
): Promise<{ owned: string[]; shared: string[] }> {
  const rows = await db
    .select({ noteId: noteMembers.noteId, role: noteMembers.role })
    .from(noteMembers)
    .where(eq(noteMembers.userId, userId));
  return {
    owned: rows.filter((r) => r.role === 'owner').map((r) => r.noteId),
    shared: rows.filter((r) => r.role !== 'owner').map((r) => r.noteId),
  };
}

export interface DeleteAllResult {
  /** Notes I own, gone forever (with their attachments' files). */
  deleted: number;
  /** Notes owned by someone else that I simply left. */
  left: number;
  /** My labels, which have nothing left to organize. */
  labels: number;
}

/**
 * "Delete all my notes" — the Settings escape hatch, past the trash and past
 * undo. It does NOT touch other people's data: notes I own are destroyed, and
 * notes merely SHARED with me are left (my membership row goes, the note does
 * not), which empties my board without deleting from under a collaborator.
 * My labels go too, and so do my reminders on the notes I leave — a reminder
 * is per-user data, and one left behind would keep firing and keep publishing
 * the owner's words in my calendar feed (the same cleanup "leave" does).
 * One transaction: a failure part-way must not leave the notes gone and the
 * memberships, reminders or labels behind.
 */
export async function deleteAllNotes(
  db: Db,
  userId: string,
  storage?: Storage,
): Promise<DeleteAllResult> {
  const { keys, result } = await db.transaction(async (tx) => {
    const ownedIds = (
      await tx.select({ id: notes.id }).from(notes).where(eq(notes.ownerId, userId))
    ).map((r) => r.id);
    // Files are unlinked only after the rows are gone, so a failure mid-way
    // leaves rows pointing at files rather than rows pointing at nothing.
    const keys =
      ownedIds.length > 0 ? await attachmentKeysForNotes(tx as unknown as Db, ownedIds) : [];

    const deleted =
      ownedIds.length === 0
        ? []
        : await tx.delete(notes).where(inArray(notes.id, ownedIds)).returning({ id: notes.id });

    const left = await tx
      .delete(noteMembers)
      .where(and(eq(noteMembers.userId, userId), ne(noteMembers.role, 'owner')))
      .returning({ noteId: noteMembers.noteId });
    // Reminders have no foreign key to the membership, so the ones I kept on
    // notes I just left go by hand (mine on my own notes cascaded with them).
    if (left.length > 0) {
      await tx.delete(remindersTable).where(
        and(
          eq(remindersTable.userId, userId),
          inArray(
            remindersTable.noteId,
            left.map((r) => r.noteId),
          ),
        ),
      );
    }

    // The labels go with the notes: they are mine alone, and an account emptied
    // on purpose should not keep a sidebar full of names that organize nothing.
    // `note_labels` rows are already gone with the notes, and cascade takes any
    // that hung on notes I merely left.
    const droppedLabels = await tx
      .delete(labelsTable)
      .where(eq(labelsTable.userId, userId))
      .returning({ id: labelsTable.id });

    return {
      keys,
      result: { deleted: deleted.length, left: left.length, labels: droppedLabels.length },
    };
  });

  if (storage && keys.length > 0) await unlinkAttachmentFiles(storage, keys);
  return result;
}

export async function copyNote(
  db: Db,
  userId: string,
  noteId: string,
  quota: QuotaOpts,
  storage?: Storage,
): Promise<FullNote> {
  return db.transaction(async (tx) => {
    const { member, note } = await assertNoteAccess(tx as unknown as Db, userId, noteId);
    assertNotTrashed(note);
    const items = (await loadItems(tx, [noteId])).get(noteId) ?? [];

    const [newNote] = await tx
      .insert(notes)
      .values({
        ownerId: userId,
        type: note.type,
        title: note.title,
        bodyHtml: note.bodyHtml,
        bodyText: note.bodyText,
        hasLinks: note.hasLinks,
        hiddenLinks: note.hiddenLinks,
        hiddenThings: note.hiddenThings,
        lastEditedBy: userId,
      })
      .returning();

    const position = await topPosition(tx, userId);
    // Copies content, color and background — not pin/collaborators/reminders.
    const [newMember] = await tx
      .insert(noteMembers)
      .values({
        noteId: newNote!.id,
        userId,
        role: 'owner',
        color: member.color,
        background: member.background,
        position,
      })
      .returning();

    let newItems: ItemRow[] = [];
    if (items.length > 0) {
      newItems = await tx
        .insert(noteItems)
        .values(
          items.map((i) => ({
            noteId: newNote!.id,
            text: i.text,
            html: i.html,
            checked: i.checked,
            indent: i.indent,
            position: i.position,
          })),
        )
        .returning();
    }

    // "Make a copy" clones MY labels (not collaborators/reminders/pin).
    const myLabels = (await loadLabelIds(tx, userId, [noteId])).get(noteId) ?? [];
    if (myLabels.length > 0) {
      await tx
        .insert(noteLabels)
        .values(myLabels.map((labelId) => ({ noteId: newNote!.id, userId, labelId })));
    }

    // Attachment files are duplicated too (Keep parity).
    if (storage) {
      await copyAttachments(tx as unknown as Db, storage, noteId, newNote!.id, quota);
    }
    const newAtts = (await loadAttachments(tx, [newNote!.id])).get(newNote!.id) ?? [];
    const selfCollabs = (await loadCollaborators(tx, [newNote!.id])).get(newNote!.id) ?? [];

    return toFullNote(newNote!, newMember!, newItems, myLabels, newAtts, null, selfCollabs);
  });
}

/**
 * Merge N notes into the first one (Apple Notes has this; Keep does not).
 *
 * The survivor is an EXISTING note, not a new one: it keeps its id, so deep
 * links, reminders, collaborators and per-user state all survive, and the
 * sources go to the trash — which is the undo, for as long as retention lasts.
 * A forced version snapshot is taken first, so the pre-merge content is one
 * click away in the history even after the trash is emptied.
 *
 * The survivor's TYPE decides how the sources are folded in: into a text note
 * each source arrives as markdown (its title demoted to `## `), into a list
 * note each source arrives as items (a text source's paragraphs converted the
 * same way "Show checkboxes" converts them, formatting included). A list
 * survivor that has text of its own (a mixed note, DECISIONS #72) keeps it
 * as it is: the sources only ever add to the checklist.
 */
export async function mergeNotes(
  db: Db,
  userId: string,
  noteIds: string[],
  quota: QuotaOpts,
  storage: Storage,
): Promise<FullNote> {
  const ids = [...new Set(noteIds)];
  if (ids.length < 2) throw errors.badRequest('Merging needs at least two distinct notes');
  const [targetId, ...sourceIds] = ids as [string, ...string[]];

  return db.transaction(async (tx) => {
    // Ownership on every note, including the survivor: a merge trashes the
    // sources, and trashing is owner-only.
    const loaded = [];
    for (const id of ids) {
      const { note } = await assertNoteAccess(tx as unknown as Db, userId, id, 'owner');
      assertNotTrashed(note);
      loaded.push(note);
    }
    const [target, ...sources] = loaded as [NoteRow, ...NoteRow[]];
    const itemsByNote = await loadItems(tx, ids);

    await maybeSnapshot(tx, target, userId, { force: true });

    if (target.type === 'list') {
      const existing = itemsByNote.get(targetId) ?? [];
      const appended: { text: string; html: string; checked: boolean; indent: 0 | 1 }[] = [];
      for (const source of sources) {
        // The title would otherwise be the one thing a merge silently drops.
        if (source.title.trim() !== '') {
          appended.push({
            text: source.title.trim(),
            html: '',
            checked: false,
            indent: 0,
          });
        }
        // A text source's paragraphs, and a mixed source's text above its list.
        appended.push(...bodyHtmlToItems(source.bodyHtml));
        if (source.type === 'list') {
          for (const item of itemsByNote.get(source.id) ?? []) {
            appended.push({
              text: item.text,
              html: item.html,
              checked: item.checked,
              indent: (item.indent === 1 ? 1 : 0) as 0 | 1,
            });
          }
        }
      }
      if (appended.some((item) => item.text.length > LIMITS.itemTextMax)) {
        throw errors.cannotConvert('convert_line_too_long');
      }
      if (existing.length + appended.length > LIMITS.itemsPerNoteMax) {
        throw errors.conflict(
          'item_limit_reached',
          'Item limit reached',
          `A merged list cannot exceed ${LIMITS.itemsPerNoteMax} items.`,
        );
      }
      if (appended.length > 0) {
        const last = existing.at(-1)?.position ?? null;
        const positions = positionsBetween(last, null, appended.length);
        await tx.insert(noteItems).values(
          appended.map((item, i) => ({
            noteId: targetId,
            text: item.text,
            html: item.html,
            checked: item.checked,
            indent: item.indent,
            position: positions[i]!,
          })),
        );
      }
    } else {
      const blocks = [htmlToMarkdown(target.bodyHtml)];
      for (const source of sources) {
        const md = noteToMarkdown({
          title: source.title,
          type: source.type as 'text' | 'list',
          bodyHtml: source.bodyHtml,
          items: (itemsByNote.get(source.id) ?? []).map((i) => ({
            text: i.text,
            html: i.html,
            checked: i.checked,
            indent: (i.indent === 1 ? 1 : 0) as 0 | 1,
          })),
        });
        // The survivor already has a title, so a source's `# ` becomes a `## `
        // section head rather than a second document title.
        blocks.push(md.startsWith('# ') ? `#${md}` : md);
      }
      const markdown = blocks
        .map((b) => b.trim())
        .filter((b) => b !== '')
        .join('\n\n');
      const derived = deriveContent(renderMarkdown(markdown), (length) =>
        errors.conflict(
          'conflict',
          'Merged note too long',
          `The merged note would be ${length} characters; the limit is ${LIMITS.noteBodyTextMax}.`,
        ),
      );
      await tx
        .update(notes)
        .set({ ...derived, lastEditedBy: userId })
        .where(eq(notes.id, targetId));
    }

    // Attachments follow their note, so the merge copies the files rather than
    // re-pointing rows: the source stays intact in the trash and restores whole.
    // A merge never drops one: every source file is checked before anything is
    // copied, and a file that cannot be copied fails the whole merge — the
    // transaction leaves every note as it was.
    const [{ count: attCount } = { count: 0 }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(attachmentsTable)
      .where(inArray(attachmentsTable.noteId, ids));
    if (attCount > LIMITS.attachmentsPerNoteMax) {
      throw errors.conflict(
        'attachment_limit_reached',
        'Attachment limit reached',
        `A merged note cannot exceed ${LIMITS.attachmentsPerNoteMax} attachments.`,
      );
    }
    const sourceFiles = await tx
      .select({ storageKey: attachmentsTable.storageKey })
      .from(attachmentsTable)
      .where(inArray(attachmentsTable.noteId, sourceIds));
    for (const file of sourceFiles) {
      if (!(await storage.exists('attachments', file.storageKey)))
        throw errors.attachmentUnavailable();
    }
    for (const source of sources) {
      await copyAttachments(tx as unknown as Db, storage, source.id, targetId, quota, {
        missing: 'fail',
      });
    }

    // Labels are per-user, so the union is simply mine from every source.
    const labelsBySource = await loadLabelIds(tx, userId, sourceIds);
    const targetLabels = new Set((await loadLabelIds(tx, userId, [targetId])).get(targetId) ?? []);
    const newLabels = [...new Set([...labelsBySource.values()].flat())].filter(
      (id) => !targetLabels.has(id),
    );
    if (newLabels.length > 0) {
      await tx
        .insert(noteLabels)
        .values(newLabels.map((labelId) => ({ noteId: targetId, userId, labelId })))
        .onConflictDoNothing();
    }

    await tx.update(notes).set({ trashedAt: new Date() }).where(inArray(notes.id, sourceIds));
    await tx
      .update(noteMembers)
      .set({ pinned: false })
      .where(inArray(noteMembers.noteId, sourceIds));

    return loadFullNote(tx, userId, targetId);
  });
}

export async function convertNote(
  db: Db,
  userId: string,
  noteId: string,
  { to, keepText, lines, back }: ConvertNote,
): Promise<FullNote> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    if (note.type === to) return loadFullNote(tx, userId, noteId);

    await maybeSnapshot(tx, note, userId, { force: true });

    if (back) {
      const { bodyHtml, bodyText, hasLinks } = deriveContent(back.bodyHtml);
      await tx.delete(noteItems).where(eq(noteItems.noteId, noteId));
      if (to === 'list') await insertItems(tx, noteId, back.items.map(newItem));
      await tx
        .update(notes)
        .set({ type: to, bodyHtml, bodyText, hasLinks, lastEditedBy: userId })
        .where(eq(notes.id, noteId));
    } else if (to === 'list' && keepText) {
      // "Add checkboxes" (an OpenKeep extra, DECISIONS #72): the text stays
      // as it is and an empty checklist opens under it — a mixed note.
      await tx
        .update(notes)
        .set({ type: 'list', lastEditedBy: userId })
        .where(eq(notes.id, noteId));
    } else if (to === 'list') {
      const { items, refused } = textToItems(note.bodyHtml);
      if (refused) throw errors.cannotConvert(refused);
      const ids = idsOfLines(
        items.map((item) => item.text),
        lines ?? [],
      );
      await insertItems(
        tx,
        noteId,
        items.map((item, i) => ({ ...item, id: ids[i] })),
      );
      await tx
        .update(notes)
        .set({ type: 'list', bodyHtml: '', bodyText: '', hasLinks: false, lastEditedBy: userId })
        .where(eq(notes.id, noteId));
    } else {
      const items = (await loadItems(tx, [noteId])).get(noteId) ?? [];
      const [prefs] = await tx
        .select({
          extras: userSettings.openkeepExtras,
          checkedToBottom: userSettings.moveCheckedToBottom,
        })
        .from(userSettings)
        .where(eq(userSettings.userId, userId));
      const text = itemsToText(
        {
          bodyHtml: note.bodyHtml,
          items: items.map((i) => ({ ...i, indent: i.indent === 1 ? 1 : 0 })),
        },
        { bullets: prefs?.extras ?? false, checkedLast: prefs?.checkedToBottom ?? true },
      );
      if (text.refused) throw errors.cannotConvert(text.refused);
      const { bodyHtml, bodyText, hasLinks } = deriveContent(text.bodyHtml, () =>
        errors.cannotConvert('convert_list_too_long'),
      );
      await tx.delete(noteItems).where(eq(noteItems.noteId, noteId));
      await tx
        .update(notes)
        .set({ type: 'text', bodyHtml, bodyText, hasLinks, lastEditedBy: userId })
        .where(eq(notes.id, noteId));
    }

    return loadFullNote(tx, userId, noteId);
  });
}

// ---------------------------------------------------------------- versions

export async function listVersions(
  db: Db,
  userId: string,
  noteId: string,
  opts: { current?: boolean } = {},
): Promise<NoteVersionMeta[]> {
  const { note } = await assertNoteAccess(db, userId, noteId);
  const rows = await db
    .select({ version: noteVersions, author: userTable.name })
    .from(noteVersions)
    .leftJoin(userTable, eq(userTable.id, noteVersions.createdBy))
    .where(eq(noteVersions.noteId, noteId))
    .orderBy(newestVersionFirst);
  const versions = rows.map(({ version, author }) => ({
    id: version.id,
    createdAt: version.createdAt.toISOString(),
    createdBy: version.createdBy,
    createdByName: author,
  }));
  if (!opts.current) return versions;

  const [editor] = await db
    .select({ name: userTable.name })
    .from(userTable)
    .where(eq(userTable.id, note.lastEditedBy ?? ''));
  const items = (await loadItems(db, [noteId])).get(noteId) ?? [];
  const newest = rows[0]?.version;
  // An import files what arrived, so a note nobody has touched since is there twice.
  if (newest && sameContent(newest, versionContent(note, items))) versions.shift();
  return [
    {
      id: noteId,
      createdAt: note.updatedAt.toISOString(),
      createdBy: note.lastEditedBy,
      createdByName: editor?.name ?? null,
      current: true,
    },
    ...versions,
  ];
}

export async function versionAsMarkdown(
  db: Db,
  userId: string,
  noteId: string,
  versionId: string,
): Promise<{ filename: string; content: string }> {
  await assertNoteAccess(db, userId, noteId);
  const [v] = await db
    .select()
    .from(noteVersions)
    .where(and(eq(noteVersions.id, versionId), eq(noteVersions.noteId, noteId)))
    .limit(1);
  if (!v) throw errors.notFound();

  // Markdown, matching the note's own `.md` download: the stored markdown
  // body, then task items for a checklist (both, for a mixed note).
  const list = v.items
    ? v.items
        .map(
          (i) => `${i.indent === 1 ? '  ' : ''}- [${i.checked ? 'x' : ' '}] ${itemToMarkdown(i)}`,
        )
        .join('\n')
    : '';
  const body = [v.bodyText, list].filter((part) => part !== '').join('\n\n');
  const content = `${v.title ? `# ${v.title}\n\n` : ''}${body}\n`;
  const stamp = v.createdAt.toISOString().slice(0, 10);
  const namePart =
    (v.title || 'note')
      .slice(0, 40)
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .trim() || 'note';
  return { filename: `${namePart}-${stamp}.md`, content };
}

export async function restoreVersion(
  db: Db,
  userId: string,
  noteId: string,
  versionId: string,
): Promise<FullNote> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    const [v] = await tx
      .select()
      .from(noteVersions)
      .where(and(eq(noteVersions.id, versionId), eq(noteVersions.noteId, noteId)))
      .limit(1);
    if (!v) throw errors.notFound();

    // Snapshot the current state first, so restore itself is undoable.
    await maybeSnapshot(tx, note, userId, { force: true });

    await tx.delete(noteItems).where(eq(noteItems.noteId, noteId));
    if (v.items) {
      if (v.items.length > 0) {
        const positions = positionsBetween(null, null, v.items.length);
        await tx.insert(noteItems).values(
          v.items.map((item, i) => ({
            noteId,
            ...(itemContent({ text: item.text, html: item.html }) ?? { text: '', html: '' }),
            checked: item.checked,
            indent: item.indent === 1 ? 1 : 0,
            position: positions[i]!,
          })),
        );
      }
      await tx
        .update(notes)
        .set({
          type: 'list',
          title: v.title,
          // A mixed note's text comes back with its checklist (DECISIONS #72).
          ...(v.bodyText === ''
            ? { bodyHtml: '', bodyText: '', hasLinks: false }
            : deriveContent(renderMarkdown(v.bodyText))),
          lastEditedBy: userId,
        })
        .where(eq(notes.id, noteId));
    } else {
      await tx
        .update(notes)
        .set({
          type: 'text',
          title: v.title,
          // Versions hold markdown, so the formatting comes back with the text.
          ...deriveContent(renderMarkdown(v.bodyText)),
          lastEditedBy: userId,
        })
        .where(eq(notes.id, noteId));
    }

    return loadFullNote(tx, userId, noteId);
  });
}

// ---------------------------------------------------------------- protection

/**
 * Protect / unprotect MY copy of a note. Locking needs no credential — hiding
 * something is never the dangerous direction — while unlocking rides on the
 * reveal the session already earned, so `assertNoteAccess` refusing a locked
 * note without one is the whole check.
 *
 * A note shared with other people locks for me alone: `note_members` is where
 * per-user state lives, and my curtain is not theirs to notice.
 */
export async function setNoteLocked(
  db: Db,
  userId: string,
  noteId: string,
  locked: boolean,
): Promise<NoteLockResult> {
  // Locking is allowed from behind the curtain; unlocking is not, so an
  // already-locked note demands the reveal that assertNoteAccess enforces.
  const { note } = await assertNoteAccess(db, userId, noteId, 'member', { allowLocked: locked });
  assertNotTrashed(note);
  await db
    .update(noteMembers)
    .set({ locked })
    .where(and(eq(noteMembers.noteId, noteId), eq(noteMembers.userId, userId)));
  return { id: noteId, locked };
}

// ---------------------------------------------------------------- purge

/** pg-boss `purge-trash` handler body (invoked directly in tests with a fake clock). */
export async function purgeExpiredTrash(
  db: Db,
  now: Date = new Date(),
  storage?: Storage,
  retentionDays: number = LIMITS.trashRetentionDays,
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const expiredIds = (
    await db
      .select({ id: notes.id })
      .from(notes)
      .where(and(isNotNull(notes.trashedAt), lt(notes.trashedAt, cutoff)))
  ).map((r) => r.id);
  if (expiredIds.length === 0) return 0;
  const keys = await attachmentKeysForNotes(db, expiredIds);
  const deleted = await db
    .delete(notes)
    .where(inArray(notes.id, expiredIds))
    .returning({ id: notes.id });
  if (storage) await unlinkAttachmentFiles(storage, keys);
  return deleted.length;
}
