import { randomBytes } from 'node:crypto';
import type {
  Collaborator,
  InviteRole,
  KeepShareeOutcome,
  NoteColor,
  PublicNote,
} from '@openkeep/shared';
import { LIMITS, positionBefore } from '@openkeep/shared';
import { and, asc, count, eq, min, ne } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { attachments } from '../../db/schema/attachments.js';
import { user } from '../../db/schema/auth.js';
import { noteItems, noteKeepSharees, noteMembers, notes } from '../../db/schema/notes.js';
import { reminders } from '../../db/schema/reminders.js';
import { userSettings } from '../../db/schema/settings.js';
import { noteShareLinks } from '../../db/schema/sharing.js';
import { AppError, errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import type { AttachmentFile } from '../attachments/service.js';
import { attachmentColumns, streamAttachment, toAttachmentDto } from '../attachments/service.js';
import { toItemDto } from '../items/content.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';

export async function listCollaborators(
  db: Db,
  userId: string,
  noteId: string,
): Promise<Collaborator[]> {
  await assertNoteAccess(db, userId, noteId);
  const rows = await db
    .select({
      userId: noteMembers.userId,
      role: noteMembers.role,
      email: user.email,
      name: user.name,
    })
    .from(noteMembers)
    .innerJoin(user, eq(user.id, noteMembers.userId))
    .where(eq(noteMembers.noteId, noteId));
  return rows
    .map((r) => ({
      userId: r.userId,
      email: r.email,
      name: r.name,
      role: r.role as Collaborator['role'],
    }))
    .sort((a) => (a.role === 'owner' ? -1 : 1));
}

async function sharingEnabledFor(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ enabled: userSettings.sharingEnabled })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row?.enabled ?? true;
}

/**
 * Shares the note with a registered user, by email, as editor (default) or
 * viewer. As on Keep, whoever edits a note can share it on ("they can modify
 * and share the note without your permission", its help says), unless its owner
 * has turned sharing off.
 */
export async function addCollaborator(
  db: Db,
  actorId: string,
  noteId: string,
  email: string,
  role: InviteRole = 'collaborator',
): Promise<Collaborator> {
  const { note } = await assertNoteAccess(db, actorId, noteId, 'editor');

  if (!(await sharingEnabledFor(db, actorId))) {
    throw new AppError(403, 'sharing_disabled', 'Sharing is disabled in your settings');
  }
  if (note.ownerId !== actorId && !(await sharingEnabledFor(db, note.ownerId))) {
    throw errors.forbidden('The owner of this note has turned sharing off');
  }

  const [target] = await db
    .select()
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()))
    .limit(1);
  if (!target) {
    throw new AppError(
      404,
      'collaborator_not_registered',
      'No OpenKeep account with this email',
      'The person must have an account on this instance first.',
    );
  }
  if (target.id === note.ownerId) {
    throw errors.badRequest('This person already owns this note');
  }
  if (!(await sharingEnabledFor(db, target.id))) {
    throw new AppError(
      403,
      'sharing_disabled_for_target',
      'This person is not accepting shared notes',
    );
  }

  return db.transaction(async (tx) => {
    const [countRow] = await tx
      .select({ n: count() })
      .from(noteMembers)
      .where(eq(noteMembers.noteId, noteId));
    if ((countRow?.n ?? 0) >= LIMITS.collaboratorsPerNoteMax + 1) {
      throw new AppError(400, 'collaborator_limit_reached', 'Collaborator limit reached');
    }

    const [existing] = await tx
      .select()
      .from(noteMembers)
      .where(and(eq(noteMembers.noteId, noteId), eq(noteMembers.userId, target.id)));
    if (existing) {
      throw new AppError(409, 'already_collaborator', 'Already a collaborator');
    }

    // The note appears at the top of the target's board.
    const [minRow] = await tx
      .select({ min: min(noteMembers.position) })
      .from(noteMembers)
      .where(eq(noteMembers.userId, target.id));

    await tx.insert(noteMembers).values({
      noteId,
      userId: target.id,
      role,
      position: positionBefore(minRow?.min ?? null),
      // Keep asks the newcomer before opening a note someone else shared.
      pendingShareAt: new Date(),
    });

    return { userId: target.id, email: target.email, name: target.name, role };
  });
}

const OUTCOME_BY_CODE: Record<string, KeepShareeOutcome> = {
  collaborator_not_registered: 'no_account',
  sharing_disabled_for_target: 'not_accepting',
  sharing_disabled: 'sharing_disabled',
  already_collaborator: 'already_shared',
  collaborator_limit_reached: 'limit_reached',
};

/**
 * The owner re-shares an imported note with people Keep had it shared with —
 * the one place those remembered emails turn into memberships, and only when
 * the owner asks. Everything goes through `addCollaborator`, so a person needs
 * a registered account that accepts shared notes, exactly as for a typed
 * address; each one answers on its own, and one refusal never stops the rest.
 */
export async function shareKeepSharees(
  db: Db,
  ownerId: string,
  noteId: string,
  emails: string[] | undefined,
  role: InviteRole,
): Promise<{ email: string; outcome: KeepShareeOutcome; collaborator?: Collaborator }[]> {
  await assertNoteAccess(db, ownerId, noteId, 'owner');
  const kept = (
    await db
      .select({ email: noteKeepSharees.email })
      .from(noteKeepSharees)
      .where(eq(noteKeepSharees.noteId, noteId))
      .orderBy(asc(noteKeepSharees.createdAt), asc(noteKeepSharees.email))
  ).map((r) => r.email);
  const wanted =
    emails === undefined ? kept : [...new Set(emails.map((e) => e.trim().toLowerCase()))];

  const results: { email: string; outcome: KeepShareeOutcome; collaborator?: Collaborator }[] = [];
  for (const email of wanted) {
    // Only people Keep recorded: this is not a second invite box.
    if (!kept.includes(email)) {
      results.push({ email, outcome: 'failed' });
      continue;
    }
    try {
      const collaborator = await addCollaborator(db, ownerId, noteId, email, role);
      results.push({ email, outcome: 'shared', collaborator });
    } catch (err) {
      results.push({
        email,
        outcome: (err instanceof AppError && OUTCOME_BY_CODE[err.code]) || 'failed',
      });
    }
  }
  return results;
}

/** Forget one remembered person, or all of them when no address is named. */
export async function forgetKeepSharees(
  db: Db,
  ownerId: string,
  noteId: string,
  email?: string,
): Promise<void> {
  await assertNoteAccess(db, ownerId, noteId, 'owner');
  await db
    .delete(noteKeepSharees)
    .where(
      email === undefined
        ? eq(noteKeepSharees.noteId, noteId)
        : and(
            eq(noteKeepSharees.noteId, noteId),
            eq(noteKeepSharees.email, email.trim().toLowerCase()),
          ),
    );
}

/**
 * Owner flips an existing member between editor and viewer. The owner's own
 * row is untouchable — a note without an owner has nobody who can delete it.
 */
export async function setCollaboratorRole(
  db: Db,
  ownerId: string,
  noteId: string,
  targetUserId: string,
  role: InviteRole,
): Promise<Collaborator> {
  await assertNoteAccess(db, ownerId, noteId, 'owner');
  if (targetUserId === ownerId) throw errors.badRequest('The owner keeps their own permission');

  const [updated] = await db
    .update(noteMembers)
    .set({ role })
    .where(
      and(
        eq(noteMembers.noteId, noteId),
        eq(noteMembers.userId, targetUserId),
        ne(noteMembers.role, 'owner'),
      ),
    )
    .returning({ userId: noteMembers.userId, role: noteMembers.role });
  if (!updated) throw errors.notFound();

  const [target] = await db.select().from(user).where(eq(user.id, targetUserId)).limit(1);
  return {
    userId: updated.userId,
    email: target?.email ?? '',
    name: target?.name ?? '',
    role: updated.role as Collaborator['role'],
  };
}

/**
 * Takes a person off the note. Who edits it can take anyone off but the owner,
 * as on Keep; a viewer only themself (leave).
 */
export async function removeCollaborator(
  db: Db,
  actorId: string,
  noteId: string,
  targetUserId: string,
): Promise<'removed' | 'left'> {
  const { member, note } = await assertNoteAccess(db, actorId, noteId);

  const isSelf = actorId === targetUserId;
  if (member.role === 'viewer' && !isSelf) {
    throw errors.forbidden('Viewers cannot remove other people');
  }
  if (targetUserId === note.ownerId) {
    throw isSelf
      ? errors.badRequest('The owner cannot leave their own note')
      : errors.forbidden('The owner cannot be removed from their note');
  }

  return db.transaction(async (tx) => {
    const deleted = await tx
      .delete(noteMembers)
      .where(
        and(
          eq(noteMembers.noteId, noteId),
          eq(noteMembers.userId, targetUserId),
          // Any non-owner row: editor or viewer. The owner is removed with the note.
          ne(noteMembers.role, 'owner'),
        ),
      )
      .returning({ role: noteMembers.role });
    if (deleted.length === 0) throw errors.notFound();
    // Invited again, they could edit, and that is the owner's to give.
    if (deleted[0]?.role === 'viewer' && member.role !== 'owner' && !isSelf) {
      throw errors.forbidden('Only the owner can remove someone who may only view');
    }
    // note_labels cascade via the composite FK; the reminder is per-user data.
    await tx
      .delete(reminders)
      .where(and(eq(reminders.noteId, noteId), eq(reminders.userId, targetUserId)));
    return isSelf ? 'left' : 'removed';
  });
}

/* ------------------------------------------------------------------ *
 * Public read-only links
 * ------------------------------------------------------------------ */

/** 24 random bytes, base64url — 192 bits of address that has to be guessed. */
const TOKEN_BYTES = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ShareLinkRow = typeof noteShareLinks.$inferSelect;

/** Handing the note to people with no account is the owner's call alone. */
export async function getShareLink(
  db: Db,
  userId: string,
  noteId: string,
): Promise<ShareLinkRow | null> {
  await assertNoteAccess(db, userId, noteId, 'owner');
  const [row] = await db
    .select()
    .from(noteShareLinks)
    .where(eq(noteShareLinks.noteId, noteId))
    .limit(1);
  return row ?? null;
}

/**
 * Issue (or re-issue) the link. Re-issuing overwrites the row, so the previous
 * address dies in the same breath — "regenerate" and "revoke" are the same
 * guarantee, and there is never a second live address to keep track of.
 */
export async function createShareLink(
  db: Db,
  userId: string,
  noteId: string,
  expiresInDays: number | null,
): Promise<ShareLinkRow> {
  const { note } = await assertNoteAccess(db, userId, noteId, 'owner');
  assertNotTrashed(note);
  if (!(await sharingEnabledFor(db, userId))) {
    throw new AppError(403, 'sharing_disabled', 'Sharing is disabled in your settings');
  }

  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const expiresAt = expiresInDays === null ? null : new Date(Date.now() + expiresInDays * DAY_MS);
  const [row] = await db
    .insert(noteShareLinks)
    .values({ noteId, token, createdBy: userId, expiresAt })
    .onConflictDoUpdate({
      target: noteShareLinks.noteId,
      set: { token, createdBy: userId, expiresAt, createdAt: new Date() },
    })
    .returning();
  if (!row) throw errors.internal('Could not create the link');
  return row;
}

export async function revokeShareLink(db: Db, userId: string, noteId: string): Promise<void> {
  await assertNoteAccess(db, userId, noteId, 'owner');
  await db.delete(noteShareLinks).where(eq(noteShareLinks.noteId, noteId));
}

/**
 * The token → note resolution every public route starts from. A link that
 * expired, or whose note went to the trash, resolves to nothing — the same
 * nothing an invented token resolves to, so the 404 is never an oracle.
 * Trashing is reversible, and so is this: restoring the note revives the link.
 *
 * An OWNER who protects the note darkens the link the same reversible way.
 * A protected note that the whole internet can still read is not protected,
 * and the lock is the more recent instruction of the two.
 */
async function noteIdForToken(db: Db, token: string, now: Date): Promise<string | null> {
  const [row] = await db
    .select({
      noteId: noteShareLinks.noteId,
      expiresAt: noteShareLinks.expiresAt,
      trashedAt: notes.trashedAt,
      locked: noteMembers.locked,
    })
    .from(noteShareLinks)
    .innerJoin(notes, eq(notes.id, noteShareLinks.noteId))
    .innerJoin(noteMembers, and(eq(noteMembers.noteId, notes.id), eq(noteMembers.role, 'owner')))
    .where(eq(noteShareLinks.token, token))
    .limit(1);
  if (!row || row.trashedAt !== null || row.locked) return null;
  if (row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime()) return null;
  return row.noteId;
}

export async function publicNoteByToken(
  db: Db,
  token: string,
  now: Date = new Date(),
): Promise<PublicNote | null> {
  const noteId = await noteIdForToken(db, token, now);
  if (noteId === null) return null;

  const [row] = await db
    .select({ note: notes, color: noteMembers.color })
    .from(notes)
    .innerJoin(noteMembers, and(eq(noteMembers.noteId, notes.id), eq(noteMembers.role, 'owner')))
    .where(eq(notes.id, noteId))
    .limit(1);
  if (!row) return null;

  const items = await db
    .select()
    .from(noteItems)
    .where(eq(noteItems.noteId, noteId))
    .orderBy(asc(noteItems.position), asc(noteItems.id));
  const atts = await db
    .select(attachmentColumns)
    .from(attachments)
    .where(eq(attachments.noteId, noteId))
    .orderBy(asc(attachments.createdAt), asc(attachments.id));

  return {
    type: row.note.type as PublicNote['type'],
    title: row.note.title,
    bodyHtml: row.note.bodyHtml,
    items: items.map(toItemDto),
    // The words read out of images and recordings stay with the account: a
    // link shows the note, it does not hand out a machine transcript of it.
    attachments: atts.map((a) => ({ ...toAttachmentDto(a), text: null, textStatus: null })),
    color: row.color as NoteColor,
    createdAt: row.note.createdAt.toISOString(),
    updatedAt: row.note.updatedAt.toISOString(),
  };
}

/**
 * Attachment bytes for a link holder. The token scopes the lookup to its own
 * note, so an id from a different note is a 404 rather than a leak — which is
 * what a signed URL would have bought, without a second secret to manage.
 */
export async function openPublicAttachment(
  db: Db,
  storage: Storage,
  token: string,
  attachmentId: string,
  variant: 'file' | 'thumb',
  rangeHeader?: string,
): Promise<AttachmentFile> {
  const noteId = await noteIdForToken(db, token, new Date());
  if (noteId === null) throw errors.notFound();
  const [att] = await db
    .select(attachmentColumns)
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.noteId, noteId)))
    .limit(1);
  if (!att) throw errors.notFound();
  return streamAttachment(storage, att, variant, rangeHeader);
}
