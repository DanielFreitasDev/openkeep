import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';
import { THING_CATEGORIES } from '../lib/things.js';
import { zAttachment, zLinkPreview } from './attachments.js';
import { zId, zNoteBackground, zNoteColor, zNoteRole } from './common.js';
import { zCollaborator } from './realtime.js';
import { zReminder } from './reminders.js';

export const zNoteType = z.enum(['text', 'list']);
export const zIndent = z.union([z.literal(0), z.literal(1)]);

/**
 * An item's rich form (COMP-02, DECISIONS #71): `''` for a plain Normal item,
 * else one `<p>`, `<h1>` or `<h2>` with `<strong>`/`<em>`/`<u>` inside. On the
 * way in it is sanitized and rebuilt by the server, and `text` is derived
 * from it; a write that sends only `text` keeps the block and drops the marks.
 */
export const zItemHtml = z.string().max(LIMITS.itemHtmlMax);

export const zNoteItem = z.object({
  id: zId,
  /** Plain projection of the item — what search, the MCP and webhooks read. */
  text: z.string().max(LIMITS.itemTextMax),
  html: zItemHtml,
  checked: z.boolean(),
  indent: zIndent,
  position: z.string(),
});
export type NoteItem = z.infer<typeof zNoteItem>;

/**
 * A person the note was shared with in Google Keep, as the Takeout recorded it.
 * Information for the owner: it is not a membership and nothing was sent.
 */
export const zKeepSharee = z.object({
  email: z.string().max(320),
  /** The sharee's `type` as Takeout wrote it ("USER"); null when it did not say. */
  type: z.string().max(32).nullable(),
});
export type KeepSharee = z.infer<typeof zKeepSharee>;

/** Addresses in a note whose preview somebody took off (Keep's "Remove"). */
export const zHiddenLinks = z.array(z.string().max(LIMITS.linkUrlMax)).max(LIMITS.hiddenLinksMax);

/** The "Things" a note was taken out of by hand (Keep's "Remove from results"). */
export const zHiddenThings = z.array(z.enum(THING_CATEGORIES)).max(THING_CATEGORIES.length);

/** A note as the requesting user sees it: shared content + their per-user state. */
export const zFullNote = z.object({
  id: zId,
  type: zNoteType,
  title: z.string(),
  bodyHtml: z.string(),
  hasLinks: z.boolean(),
  /** Optional, this and the next, for the copies a browser kept from before they existed. */
  hiddenLinks: zHiddenLinks.optional(),
  hiddenThings: zHiddenThings.optional(),
  /**
   * The previews this server already holds for the note's addresses, `url` as
   * the note writes it, so the card paints whole; a missing one is asked for.
   */
  linkPreviews: z.array(zLinkPreview).optional(),
  items: z.array(zNoteItem),
  /** Per-user label assignment. */
  labelIds: z.array(zId),
  attachments: z.array(zAttachment),
  /** My reminder on this note (per-user). */
  reminder: zReminder.nullable(),
  /** All members incl. the owner (shown as avatars when shared). */
  collaborators: z.array(zCollaborator),
  /**
   * Who Keep had this note shared with (imported from Takeout) — owner only,
   * and absent when there is nothing to show. Not a membership.
   */
  keepSharees: z.array(zKeepSharee).optional(),
  role: zNoteRole,
  pinned: z.boolean(),
  archived: z.boolean(),
  /** Kept as a starting shape rather than a note: out of every other view. */
  isTemplate: z.boolean(),
  /**
   * Protected (per-user). While it is true and this session has not
   * re-authenticated, `title`, `bodyHtml`, `items` and `attachments` arrive
   * empty — the note is a locked card, not a note the client is hiding.
   */
  locked: z.boolean(),
  color: zNoteColor,
  background: zNoteBackground,
  /**
   * The list's completed items are folded away, on the card and in the open
   * note alike. Optional for the copies a browser kept from before it existed.
   */
  completedCollapsed: z.boolean().optional(),
  position: z.string(),
  /**
   * When the note was shared with me, while I have not yet opened it through
   * Keep's "This note has been shared with you" question; null otherwise.
   * Optional for the copies a browser kept from before it existed.
   */
  pendingShareAt: z.iso.datetime().nullable().optional(),
  trashedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type FullNote = z.infer<typeof zFullNote>;

export const zCreateNoteItem = z.object({
  /** Client-generated UUID, like the note's own. */
  id: zId.optional(),
  text: z.string().max(LIMITS.itemTextMax),
  html: zItemHtml.optional(),
  checked: z.boolean().default(false),
  indent: zIndent.default(0),
});
export type CreateNoteItem = z.infer<typeof zCreateNoteItem>;

export const zCreateNote = z.object({
  /** Client-generated UUIDv7 → stable ?note= URL before the server confirms. */
  id: zId.optional(),
  type: zNoteType.default('text'),
  title: z.string().max(LIMITS.noteTitleMax).default(''),
  bodyHtml: z.string().max(LIMITS.noteBodyHtmlMax).default(''),
  items: z.array(zCreateNoteItem).max(LIMITS.itemsPerNoteMax).default([]),
  pinned: z.boolean().default(false),
  color: zNoteColor.default('default'),
  background: zNoteBackground.default('none'),
  hiddenLinks: zHiddenLinks.optional(),
  completedCollapsed: z.boolean().optional(),
});
export type CreateNote = z.infer<typeof zCreateNote>;

/** The shared text fields a content PATCH can change. */
export const zContentField = z.enum(['title', 'bodyHtml']);
export type ContentField = z.infer<typeof zContentField>;

/**
 * For a write that waited offline: `contentHash` of each field as this device
 * last saw it on the server. When the server's value has moved since, the
 * device's edit is merged into the server's text (DECISIONS #75): changes to
 * different parts both apply, changes to the same part keep both texts.
 * Omitted, a field is plain last-writer-wins.
 */
export const zContentBase = z
  .object({
    title: z.string().max(64),
    bodyHtml: z.string().max(64),
  })
  .partial();
export type ContentBase = z.infer<typeof zContentBase>;

/**
 * The text each `base` hash was taken from, so the server can merge three
 * ways. A base without its text (an older client) is merged as if both sides
 * had rewritten the whole field: both texts are kept.
 */
export const zContentBaseText = z
  .object({
    title: z.string().max(LIMITS.noteTitleMax),
    bodyHtml: z.string().max(LIMITS.noteBodyHtmlMax),
  })
  .partial();
export type ContentBaseText = z.infer<typeof zContentBaseText>;

export const zPatchNoteContent = z
  .object({
    title: z.string().max(LIMITS.noteTitleMax),
    bodyHtml: z.string().max(LIMITS.noteBodyHtmlMax),
    /** Whole lists, last writer wins. */
    hiddenLinks: zHiddenLinks,
    hiddenThings: zHiddenThings,
    base: zContentBase,
    baseText: zContentBaseText,
  })
  .partial();
export type PatchNoteContent = z.infer<typeof zPatchNoteContent>;

/** Canonical (sanitized) content echoed back so caches converge. */
export const zNoteContentResult = z.object({
  id: zId,
  title: z.string(),
  bodyHtml: z.string(),
  hasLinks: z.boolean(),
  hiddenLinks: zHiddenLinks,
  hiddenThings: zHiddenThings,
  updatedAt: z.iso.datetime(),
  /**
   * Fields whose server copy had moved since the `base` the client sent, so
   * the value above is the merge of both edits rather than the text sent.
   * Absent when every field applied as sent.
   */
  merged: z.array(zContentField).optional(),
});
export type NoteContentResult = z.infer<typeof zNoteContentResult>;

export const zPatchNoteState = z
  .object({
    pinned: z.boolean(),
    archived: z.boolean(),
    isTemplate: z.boolean(),
    color: zNoteColor,
    background: zNoteBackground,
    completedCollapsed: z.boolean(),
    /**
     * Where the note goes. Without it, one that is pinned, unpinned, archived
     * or unarchived goes to the top.
     */
    position: z.string().max(256),
    /** Only `null`: "Open note" on a note just shared with me (accepting it). */
    pendingShareAt: z.null(),
  })
  .partial();
export type PatchNoteState = z.infer<typeof zPatchNoteState>;

export const zNoteStateResult = z.object({
  id: zId,
  pinned: z.boolean(),
  archived: z.boolean(),
  isTemplate: z.boolean(),
  color: zNoteColor,
  background: zNoteBackground,
  completedCollapsed: z.boolean(),
  position: z.string(),
  pendingShareAt: z.iso.datetime().nullable(),
});
export type NoteStateResult = z.infer<typeof zNoteStateResult>;

export const zConvertNote = z.object({
  to: zNoteType,
  /**
   * With `to: 'list'`: keep the text as it is and add a checklist under it —
   * a mixed note (an OpenKeep extra, DECISIONS #72) — instead of Keep's
   * conversion, which turns the text's lines into the items.
   */
  keepText: z.boolean().optional(),
  /**
   * With `to: 'list'`: the lines as the device had them, and the ids it gave
   * their items. It shows the list at once, and what is typed into an item
   * meanwhile names it; the text the server has may have changed since.
   */
  lines: z
    .array(z.object({ id: zId, text: z.string().max(LIMITS.itemTextMax) }))
    .max(LIMITS.itemsPerNoteMax)
    .optional(),
  /**
   * What the note held before the opposite conversion, word for word: Undo puts
   * it back, ticks and sub-items included, instead of converting what is there.
   */
  back: z
    .object({
      bodyHtml: z.string().max(LIMITS.noteBodyHtmlMax).default(''),
      items: z.array(zCreateNoteItem).max(LIMITS.itemsPerNoteMax).default([]),
    })
    .optional(),
});
export type ConvertNote = z.infer<typeof zConvertNote>;

/**
 * "Empty trash" on the notes that were in it on the screen, so that one put
 * back, or thrown away, at the same moment stays. Without them: on all it holds.
 */
export const zEmptyTrash = z.object({ ids: z.array(zId).max(LIMITS.emptyTrashIdsMax).optional() });
export type EmptyTrash = z.infer<typeof zEmptyTrash>;

/**
 * Merge: the FIRST id is the survivor (it keeps its id and per-user state);
 * the rest are folded into it and trashed.
 */
export const zMergeNotes = z.object({ noteIds: z.array(zId).min(2).max(50) });

/**
 * Emptying the account is past the trash and past undo, so the intent is
 * spelled out in the body: a stray POST is not enough on its own.
 */
export const zDeleteAllNotes = z.object({ confirm: z.literal('delete-all-notes') });
export type MergeNotes = z.infer<typeof zMergeNotes>;

export const zNoteVersionMeta = z.object({
  id: zId,
  createdAt: z.iso.datetime(),
  /** Who wrote it, maybe no longer on the note. Null once their account is gone. */
  createdBy: z.string().nullable(),
  createdByName: z.string().nullable(),
  /** The note as it is now, whose id the entry carries: only with `current=true`. */
  current: z.literal(true).optional(),
});
export type NoteVersionMeta = z.infer<typeof zNoteVersionMeta>;

export const zListVersionsQuery = z.object({
  /** Start with the note as it is now, and leave out a version equal to it. */
  current: z.literal('true').optional(),
});

export const zListNotesQuery = z.object({
  view: z.enum(['active', 'archived', 'trash', 'templates']).optional(),
  /**
   * Filter by label path (case-insensitive), matching the /label/* routes.
   * Nested paths work (`Work/Clients`) and always include the sub-labels below.
   */
  label: z.string().max(LIMITS.labelPathMax).optional(),
});
