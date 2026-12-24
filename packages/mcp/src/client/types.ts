import type {
  Attachment,
  CalendarFeed,
  Collaborator,
  DrawingData,
  FullNote,
  InviteRole,
  ItemPatchResult,
  ItemsReplacedResult,
  Label,
  LabelsMerged,
  LinkPreview,
  NoteContentResult,
  NoteItem,
  NoteStateResult,
  NoteVersionMeta,
  PatchNoteContent,
  PatchNoteState,
  Reminder,
  SetReminder,
  ShareLink,
  StorageUsage,
  UserSettings,
  UserSettingsPatch,
  zCreateItemInput,
  zCreateNote,
} from '@openkeep/shared';
import type { z } from 'zod';

/** Create payloads before Zod defaults are applied (all fields optional). */
export type CreateNoteInput = z.input<typeof zCreateNote>;
export type CreateItemInput = z.input<typeof zCreateItemInput>;

export type NoteView = 'active' | 'archived' | 'trash' | 'templates';
export type SearchType = 'list' | 'url' | 'image' | 'audio' | 'drawing' | 'file' | 'reminder';

export interface SearchQuery {
  q?: string;
  type?: SearchType;
  label?: string;
  color?: string;
  /** User id of a collaborator the note is shared with. */
  collaborator?: string;
}

export type SearchResult = FullNote & { headline: string | null };

/** One `.md` file on its way to POST /api/import/markdown. */
export interface MarkdownImportFile {
  filename: string;
  text: string;
}

/** Wire shape of GET /api/jobs/:id (defined inline in the server routes). */
export interface Job {
  id: string;
  kind: 'import' | 'export';
  status: 'pending' | 'running' | 'done' | 'failed';
  progress: number;
  total: number;
  error: string | null;
  summary: string | null;
  downloadReady: boolean;
}

/**
 * The complete OpenKeep REST surface the MCP tools are written against.
 * Implementations NEVER touch the database — stdio talks HTTP with a PAT,
 * the mounted /api/mcp endpoint goes through `app.inject` — so validation,
 * sanitization, authorization (404, no oracle), versioning and the realtime
 * fan-out all apply identically to AI mutations.
 */
export interface OpenKeepClient {
  // notes
  listNotes(query?: { view?: NoteView; label?: string }): Promise<FullNote[]>;
  getNote(id: string): Promise<FullNote>;
  createNote(input: CreateNoteInput): Promise<FullNote>;
  patchNoteContent(id: string, patch: PatchNoteContent): Promise<NoteContentResult>;
  patchNoteState(id: string, patch: PatchNoteState): Promise<NoteStateResult>;
  trashNote(id: string): Promise<FullNote>;
  restoreNote(id: string): Promise<FullNote>;
  deleteNoteForever(id: string): Promise<void>;
  emptyTrash(): Promise<{ deleted: number }>;
  copyNote(id: string): Promise<FullNote>;
  convertNote(id: string, to: 'text' | 'list'): Promise<FullNote>;
  mergeNotes(noteIds: string[]): Promise<FullNote>;
  deleteAllNotes(): Promise<{ deleted: number; left: number; labels: number }>;

  // versions
  listVersions(noteId: string): Promise<NoteVersionMeta[]>;
  downloadVersion(
    noteId: string,
    versionId: string,
  ): Promise<{ filename: string; content: string }>;
  restoreVersion(noteId: string, versionId: string): Promise<FullNote>;

  // checklist items
  createItem(noteId: string, input: CreateItemInput): Promise<NoteItem>;
  patchItem(
    noteId: string,
    itemId: string,
    patch: { text?: string; checked?: boolean; indent?: 0 | 1; position?: string },
  ): Promise<ItemPatchResult>;
  deleteItem(noteId: string, itemId: string): Promise<void>;
  uncheckAll(noteId: string): Promise<ItemsReplacedResult>;
  deleteChecked(noteId: string): Promise<ItemsReplacedResult>;

  // labels
  listLabels(): Promise<Label[]>;
  createLabel(name: string, parentId?: string | null): Promise<Label>;
  /** Rename and/or re-home: both ride the one PATCH the API exposes. */
  renameLabel(id: string, name?: string, parentId?: string | null): Promise<Label>;
  /** The first label goes away: its notes and sub-labels are the second one's from then on. */
  mergeLabels(id: string, into: string): Promise<LabelsMerged>;
  deleteLabel(id: string): Promise<void>;
  addLabelToNote(noteId: string, labelId: string): Promise<void>;
  removeLabelFromNote(noteId: string, labelId: string): Promise<void>;

  // reminders
  setReminder(noteId: string, input: SetReminder): Promise<Reminder>;
  deleteReminder(noteId: string): Promise<void>;
  snoozeReminder(noteId: string, until: string): Promise<Reminder>;
  completeReminder(noteId: string): Promise<Reminder>;
  dismissReminder(noteId: string): Promise<void>;

  // search & links
  search(query: SearchQuery): Promise<SearchResult[]>;
  getLinkPreview(url: string): Promise<LinkPreview>;

  // settings
  getSettings(): Promise<UserSettings>;
  updateSettings(patch: UserSettingsPatch): Promise<UserSettings>;
  getStorageUsage(): Promise<StorageUsage>;

  // collaborators
  listCollaborators(noteId: string): Promise<Collaborator[]>;
  addCollaborator(noteId: string, email: string, role?: InviteRole): Promise<Collaborator>;
  setCollaboratorRole(noteId: string, userId: string, role: InviteRole): Promise<Collaborator>;
  removeCollaborator(noteId: string, userId: string): Promise<void>;

  // public share link
  getShareLink(noteId: string): Promise<ShareLink>;
  createShareLink(noteId: string, expiresInDays: number | null): Promise<ShareLink>;
  revokeShareLink(noteId: string): Promise<void>;

  // calendar feed
  getCalendarFeed(): Promise<CalendarFeed>;
  rotateCalendarFeed(): Promise<CalendarFeed>;
  revokeCalendarFeed(): Promise<void>;

  // attachments (binary payloads as Uint8Array)
  uploadImage(noteId: string, data: Uint8Array, filename?: string): Promise<Attachment>;
  uploadAudio(noteId: string, data: Uint8Array, filename?: string): Promise<Attachment>;
  uploadFile(noteId: string, data: Uint8Array, filename: string): Promise<Attachment>;
  downloadAttachment(
    id: string,
    variant: 'file' | 'thumb',
  ): Promise<{ data: Uint8Array; mime: string }>;
  deleteAttachment(id: string): Promise<void>;

  // drawings (the PNG render travels beside its stroke vectors)
  getDrawing(attachmentId: string): Promise<DrawingData>;
  createDrawing(noteId: string, png: Uint8Array, drawing: DrawingData): Promise<Attachment>;
  updateDrawing(attachmentId: string, png: Uint8Array, drawing: DrawingData): Promise<Attachment>;

  // import/export
  startExport(): Promise<{ jobId: string }>;
  importTakeout(zip: Uint8Array, filename?: string): Promise<{ jobId: string }>;
  importMarkdown(files: MarkdownImportFile[]): Promise<{ imported: number; skipped: number }>;
  getJob(id: string): Promise<Job>;
  downloadExport(jobId: string): Promise<Uint8Array>;
}
