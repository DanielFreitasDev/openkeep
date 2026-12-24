import type {
  CreateItemInput,
  ItemPatchResult,
  ItemsReplacedResult,
  NoteItem,
  PatchItemInput,
} from '@openkeep/shared';
import { LIMITS, positionAfter, positionBefore, tickedAlong } from '@openkeep/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { noteItems, notes } from '../../db/schema/notes.js';
import { userSettings } from '../../db/schema/settings.js';
import { AppError, errors } from '../../lib/errors.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';
import { maybeSnapshot } from '../notes/service.js';
import { itemContent, toItemDto as toDto } from './content.js';

type ItemRow = typeof noteItems.$inferSelect;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

async function orderedItems(db: Db | Tx, noteId: string): Promise<ItemRow[]> {
  return db
    .select()
    .from(noteItems)
    .where(eq(noteItems.noteId, noteId))
    .orderBy(asc(noteItems.position), asc(noteItems.id));
}

/** Item edits count as content edits: touch the note for Edited/session logic. */
async function touchNote(tx: Tx, noteId: string, userId: string): Promise<void> {
  await tx.update(notes).set({ lastEditedBy: userId }).where(eq(notes.id, noteId));
}

export async function createItem(
  db: Db,
  userId: string,
  noteId: string,
  input: CreateItemInput,
): Promise<NoteItem> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    if (note.type !== 'list') throw errors.badRequest('Not a list note');
    const known = await itemNamed(tx, noteId, input.id);
    if (known) return toDto(known);
    await maybeSnapshot(tx, note, userId);

    const [row] = await tx
      .select({ n: count() })
      .from(noteItems)
      .where(eq(noteItems.noteId, noteId));
    if ((row?.n ?? 0) >= LIMITS.itemsPerNoteMax) {
      throw new AppError(
        400,
        'item_limit_reached',
        'Item limit reached',
        `A list can have up to ${LIMITS.itemsPerNoteMax} items.`,
      );
    }

    let position = input.position;
    if (position === undefined) {
      const items = await orderedItems(tx, noteId);
      const [settings] = await tx
        .select({ bottom: userSettings.addItemsToBottom })
        .from(userSettings)
        .where(eq(userSettings.userId, userId));
      const toBottom = settings?.bottom ?? true;
      position = toBottom
        ? positionAfter(items.at(-1)?.position ?? null)
        : positionBefore(items[0]?.position ?? null);
    }

    const content = itemContent(input) ?? { text: '', html: '' };
    const [created] = await tx
      .insert(noteItems)
      .values({
        ...(input.id ? { id: input.id } : {}),
        noteId,
        text: content.text,
        html: content.html,
        checked: input.checked,
        indent: input.indent,
        position,
      })
      .onConflictDoNothing({ target: noteItems.id })
      .returning();
    // Nothing inserted: another replay of the same create got in first.
    const item = created ?? (await itemNamed(tx, noteId, input.id));
    await touchNote(tx, noteId, userId);
    return toDto(item!);
  });
}

/**
 * The item a client asks to create under a name of its own, when it is there
 * already: a create made offline is sent again until its answer arrives.
 */
async function itemNamed(tx: Tx, noteId: string, id?: string): Promise<ItemRow | null> {
  if (!id) return null;
  const [item] = await tx.select().from(noteItems).where(eq(noteItems.id, id)).limit(1);
  if (item && item.noteId !== noteId) {
    throw errors.conflict('conflict', 'An item with this id already exists');
  }
  return item ?? null;
}

/**
 * Field-level LWW item patch. Ticking and opening follow the list's tree, as
 * in Keep (`tickedAlong`): a parent takes its sub-items along, and a sub-item
 * opened again opens its parent.
 */
export async function patchItem(
  db: Db,
  userId: string,
  noteId: string,
  itemId: string,
  patch: PatchItemInput,
): Promise<ItemPatchResult> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);

    const [existing] = await tx
      .select()
      .from(noteItems)
      .where(and(eq(noteItems.id, itemId), eq(noteItems.noteId, noteId)))
      .limit(1);
    if (!existing) throw errors.notFound();
    await maybeSnapshot(tx, note, userId);

    const { text, html, ...rest } = patch;
    const content = itemContent({ text, html }, existing);
    const [updated] = await tx
      .update(noteItems)
      .set({ ...rest, ...(content ?? {}) })
      .where(eq(noteItems.id, itemId))
      .returning();
    const item = updated!;

    const cascaded: ItemRow[] = [];
    if (patch.checked !== undefined) {
      const items = await orderedItems(tx, noteId);
      for (const other of tickedAlong(items, itemId, patch.checked)) {
        const [changed] = await tx
          .update(noteItems)
          .set({ checked: patch.checked })
          .where(eq(noteItems.id, other.id))
          .returning();
        cascaded.push(changed!);
      }
    }

    await touchNote(tx, noteId, userId);
    return { item: toDto(item), cascaded: cascaded.map(toDto) };
  });
}

export async function deleteItem(
  db: Db,
  userId: string,
  noteId: string,
  itemId: string,
): Promise<void> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    await maybeSnapshot(tx, note, userId);
    const deleted = await tx
      .delete(noteItems)
      .where(and(eq(noteItems.id, itemId), eq(noteItems.noteId, noteId)))
      .returning({ id: noteItems.id });
    if (deleted.length === 0) throw errors.notFound();
    await touchNote(tx, noteId, userId);
  });
}

export async function uncheckAll(
  db: Db,
  userId: string,
  noteId: string,
): Promise<ItemsReplacedResult> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    await maybeSnapshot(tx, note, userId, { force: true });
    await tx.update(noteItems).set({ checked: false }).where(eq(noteItems.noteId, noteId));
    await touchNote(tx, noteId, userId);
    return { noteId, items: (await orderedItems(tx, noteId)).map(toDto) };
  });
}

export async function deleteChecked(
  db: Db,
  userId: string,
  noteId: string,
): Promise<ItemsReplacedResult> {
  return db.transaction(async (tx) => {
    const { note } = await assertNoteAccess(tx as unknown as Db, userId, noteId, 'editor');
    assertNotTrashed(note);
    await maybeSnapshot(tx, note, userId, { force: true });
    await tx
      .delete(noteItems)
      .where(and(eq(noteItems.noteId, noteId), eq(noteItems.checked, true)));
    await touchNote(tx, noteId, userId);
    return { noteId, items: (await orderedItems(tx, noteId)).map(toDto) };
  });
}
