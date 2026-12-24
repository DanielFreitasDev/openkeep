import { z } from 'zod';
import type { Attachment } from './attachments.js';
import { type NoteRole, zNoteRole } from './common.js';
import type { Label, LabelsMerged } from './labels.js';
import type { FullNote, NoteContentResult, NoteItem, NoteStateResult } from './notes.js';
import type { Reminder } from './reminders.js';
import type { UserSettings } from './settings.js';

export const zCollaborator = z.object({
  userId: z.string(),
  email: z.string(),
  name: z.string(),
  role: zNoteRole,
});
export type Collaborator = z.infer<typeof zCollaborator>;

/** WS envelope. `origin` echoes the mutation's X-Client-Id so tabs drop their own echoes. */
export interface WsEnvelope<T extends WsEvent = WsEvent> {
  type: T['type'];
  ts: string;
  origin?: string | undefined;
  payload: T['payload'];
}

export type WsEvent =
  | { type: 'note.added'; payload: { note: FullNote } }
  | { type: 'note.updated'; payload: NoteContentResult }
  | { type: 'note.trashed'; payload: { id: string; trashedAt: string } }
  /** `position` tells its owner where it is on their board now. */
  | { type: 'note.restored'; payload: { id: string; position?: string } }
  | { type: 'note.removed'; payload: { id: string; reason: 'deleted' | 'unshared' | 'left' } }
  | { type: 'note.state_changed'; payload: NoteStateResult }
  | { type: 'note.labels_changed'; payload: { id: string; labelIds: string[] } }
  /**
   * The protection flag moved. Per-user like the rest of the membership row,
   * so this only ever travels to the person who locked it — and the note it
   * names arrives redacted on the next read unless that tab is revealed too.
   */
  | { type: 'note.lock_changed'; payload: { id: string; locked: boolean } }
  | { type: 'note.converted'; payload: { note: FullNote } }
  /** Every note of this account is gone at once — per-note events would be thousands. */
  | { type: 'notes.purged'; payload: { deleted: number; labels: number } }
  | { type: 'item.added'; payload: { noteId: string; item: NoteItem } }
  | { type: 'item.updated'; payload: { noteId: string; item: NoteItem; cascaded: NoteItem[] } }
  | { type: 'item.removed'; payload: { noteId: string; itemId: string } }
  | { type: 'items.replaced'; payload: { noteId: string; items: NoteItem[] } }
  | { type: 'label.created'; payload: { label: Label } }
  | { type: 'label.renamed'; payload: { label: Label } }
  /**
   * `labelIds` is the whole subtree that went with the delete — a client that
   * has already dropped the parent cannot work out what hung under it.
   */
  | { type: 'label.deleted'; payload: { labelId: string; labelIds: string[] } }
  | { type: 'label.merged'; payload: LabelsMerged }
  | { type: 'reminder.set'; payload: { noteId: string; reminder: Reminder } }
  | { type: 'reminder.deleted'; payload: { noteId: string } }
  | { type: 'reminder.fired'; payload: { noteId: string; title: string; remindAt: string } }
  | { type: 'reminder.dismissed'; payload: { noteId: string } }
  /** `after`: the attachment it comes right after; without it, it is the note's last. */
  | {
      type: 'attachment.added';
      payload: { noteId: string; attachment: Attachment; after?: string };
    }
  | { type: 'attachment.updated'; payload: { noteId: string; attachment: Attachment } }
  | { type: 'attachment.removed'; payload: { noteId: string; attachmentId: string } }
  | { type: 'collaborator.added'; payload: { noteId: string; collaborator: Collaborator } }
  | { type: 'collaborator.removed'; payload: { noteId: string; userId: string } }
  /**
   * Permission changed. The affected person's own `role` on the note travels
   * with it, so the tab that must go read-only learns it from the same event
   * everyone else uses to redraw the collaborator list.
   */
  | {
      type: 'collaborator.role_changed';
      payload: { noteId: string; userId: string; role: NoteRole };
    }
  | { type: 'settings.updated'; payload: Partial<UserSettings> }
  | { type: 'job.progress'; payload: { jobId: string; progress: number; total: number } }
  | { type: 'job.completed'; payload: { jobId: string; kind: 'import' | 'export' } }
  | { type: 'job.failed'; payload: { jobId: string; kind: 'import' | 'export' } }
  | { type: 'link_preview.resolved'; payload: { url: string } };

export type WsEventType = WsEvent['type'];

/**
 * Application-level heartbeat, the one thing a client may say over the socket
 * (everything else is REST). Protocol ping/pong frames are invisible to
 * browser JS, so a tab that wants to notice a half-open connection — one the
 * OS still reports as open while nothing crosses it — has to ask out loud and
 * watch for the answer. Pre-serialized: both ends compare and emit a constant
 * instead of parsing whatever arrived.
 */
export const WS_PING = '{"type":"ping"}';
export const WS_PONG = '{"type":"pong"}';
