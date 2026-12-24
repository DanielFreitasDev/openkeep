import { randomUUID } from 'node:crypto';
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
} from '@openkeep/shared';
import {
  findLabelByPath,
  flattenLabelTree,
  hasWebLink,
  htmlToPlainText,
  isLabelDescendant,
  labelSubtreeIds,
  plainTextToHtml,
  positionAfter,
} from '@openkeep/shared';
import { OpenKeepApiError } from '../client/errors.js';
import type {
  CreateItemInput,
  CreateNoteInput,
  Job,
  MarkdownImportFile,
  NoteView,
  OpenKeepClient,
  SearchQuery,
  SearchResult,
} from '../client/types.js';

function apiError(status: number, code: string, detail?: string): OpenKeepApiError {
  return new OpenKeepApiError({ type: 'about:blank', title: code, status, code, detail });
}

const DEFAULT_SETTINGS: UserSettings = {
  addItemsToBottom: true,
  moveCheckedToBottom: true,
  richLinkPreviews: true,
  sharingEnabled: true,
  language: null,
  reminderMorning: '08:00',
  reminderAfternoon: '13:00',
  reminderEvening: '18:00',
  timezone: null,
  noteSort: 'manual',
  viewMode: 'grid',
  savedSearches: [],
  openkeepExtras: false,
  errorReports: true,
  dismissedTips: [],
  aiEnabled: false,
  reflowNarrow: false,
};

/**
 * In-memory OpenKeepClient for unit tests: Map-backed, mirrors the REST
 * semantics the tools rely on (404 without oracle, note_trashed guard,
 * label_exists conflict, items ordered by insertion).
 */
export class FakeOpenKeepClient implements OpenKeepClient {
  notes = new Map<string, FullNote>();
  labels = new Map<string, Label>();
  /** `thumb` is absent for audio and files, exactly as it is server-side. */
  attachmentData = new Map<string, { data: Uint8Array; mime: string; hasThumb?: boolean }>();
  drawings = new Map<string, DrawingData>();
  jobs = new Map<string, Job>();
  versions = new Map<string, { meta: NoteVersionMeta; content: string }[]>();
  settings: UserSettings = { ...DEFAULT_SETTINGS };
  shareLinks = new Map<string, ShareLink>();
  calendarFeed: CalendarFeed = { url: null };
  storage: StorageUsage = { usedBytes: 0, quotaBytes: null };
  exportZip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  /** Ordered log of mutating calls — lets tests assert composite sequencing. */
  calls: string[] = [];

  private note(id: string): FullNote {
    const note = this.notes.get(id);
    if (!note) throw apiError(404, 'not_found');
    return note;
  }

  private editable(id: string): FullNote {
    const note = this.note(id);
    if (note.trashedAt !== null)
      throw apiError(409, 'note_trashed', 'Restore the note to edit it.');
    return note;
  }

  private touch(note: FullNote): void {
    note.updatedAt = new Date().toISOString();
  }

  seedNote(partial: Partial<FullNote> & { id?: string }): FullNote {
    const id = partial.id ?? randomUUID();
    const note: FullNote = {
      id,
      type: 'text',
      title: '',
      bodyHtml: '',
      hasLinks: false,
      items: [],
      labelIds: [],
      attachments: [],
      reminder: null,
      collaborators: [{ userId: 'me', email: 'me@example.com', name: 'Me', role: 'owner' }],
      role: 'owner',
      pinned: false,
      archived: false,
      isTemplate: false,
      locked: false,
      color: 'default',
      background: 'none',
      position: `a${this.notes.size}`,
      trashedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...partial,
    };
    this.notes.set(id, note);
    return note;
  }

  // ---------------------------------------------------------------- notes

  async listNotes(query?: { view?: NoteView; label?: string }): Promise<FullNote[]> {
    const view = query?.view ?? 'active';
    let notes = [...this.notes.values()].filter((n) => {
      const trashed = n.trashedAt !== null;
      if (view === 'trash') return trashed;
      if (view === 'templates') return !trashed && n.isTemplate;
      if (view === 'archived') return !trashed && !n.isTemplate && n.archived;
      return !trashed && !n.isTemplate && !n.archived;
    });
    if (query?.label) {
      // A label path stands for its subtree, like the real route.
      const all = [...this.labels.values()];
      const label = findLabelByPath(all, query.label);
      const ids = label ? new Set(labelSubtreeIds(all, label.id)) : new Set<string>();
      notes = notes.filter((n) => n.labelIds.some((id) => ids.has(id)));
    }
    return notes;
  }

  async getNote(id: string): Promise<FullNote> {
    return this.note(id);
  }

  async createNote(input: CreateNoteInput): Promise<FullNote> {
    this.calls.push('createNote');
    return this.seedNote({
      type: input.type ?? 'text',
      title: input.title ?? '',
      bodyHtml: input.bodyHtml ?? '',
      pinned: input.pinned ?? false,
      color: input.color ?? 'default',
      background: input.background ?? 'none',
      items: (input.items ?? []).map((item, i) => ({
        id: randomUUID(),
        text: item.text,
        html: '',
        checked: item.checked ?? false,
        indent: item.indent ?? 0,
        position: `a${i}`,
      })),
    });
  }

  async patchNoteContent(id: string, patch: PatchNoteContent): Promise<NoteContentResult> {
    this.calls.push('patchNoteContent');
    const note = this.editable(id);
    if (patch.title !== undefined) note.title = patch.title;
    if (patch.bodyHtml !== undefined) {
      note.bodyHtml = patch.bodyHtml;
      note.hasLinks = hasWebLink(patch.bodyHtml);
    }
    if (patch.hiddenLinks !== undefined) note.hiddenLinks = patch.hiddenLinks;
    if (patch.hiddenThings !== undefined) note.hiddenThings = patch.hiddenThings;
    this.touch(note);
    return {
      id,
      title: note.title,
      bodyHtml: note.bodyHtml,
      hasLinks: note.hasLinks,
      hiddenLinks: note.hiddenLinks ?? [],
      hiddenThings: note.hiddenThings ?? [],
      updatedAt: note.updatedAt,
    };
  }

  async patchNoteState(id: string, patch: PatchNoteState): Promise<NoteStateResult> {
    this.calls.push('patchNoteState');
    const note = this.editable(id);
    Object.assign(note, patch);
    return {
      id,
      pinned: note.pinned,
      archived: note.archived,
      isTemplate: note.isTemplate,
      color: note.color,
      background: note.background,
      completedCollapsed: note.completedCollapsed ?? false,
      position: note.position,
      pendingShareAt: note.pendingShareAt ?? null,
    };
  }

  async trashNote(id: string): Promise<FullNote> {
    this.calls.push('trashNote');
    const note = this.note(id);
    note.trashedAt = new Date().toISOString();
    note.pinned = false;
    return note;
  }

  async restoreNote(id: string): Promise<FullNote> {
    this.calls.push('restoreNote');
    const note = this.note(id);
    note.trashedAt = null;
    return note;
  }

  async deleteNoteForever(id: string): Promise<void> {
    const note = this.note(id);
    if (note.trashedAt === null) {
      throw apiError(409, 'conflict', 'Only trashed notes can be deleted forever');
    }
    this.notes.delete(id);
  }

  async emptyTrash(): Promise<{ deleted: number }> {
    let deleted = 0;
    for (const [id, note] of this.notes) {
      if (note.trashedAt !== null) {
        this.notes.delete(id);
        deleted++;
      }
    }
    return { deleted };
  }

  async copyNote(id: string): Promise<FullNote> {
    const source = this.editable(id);
    return this.seedNote({
      type: source.type,
      title: source.title,
      bodyHtml: source.bodyHtml,
      items: source.items.map((i) => ({ ...i, id: randomUUID() })),
      labelIds: [...source.labelIds],
      color: source.color,
      background: source.background,
    });
  }

  async convertNote(id: string, to: 'text' | 'list'): Promise<FullNote> {
    const note = this.editable(id);
    if (note.type === to) return note;
    if (to === 'list') {
      const lines = htmlToPlainText(note.bodyHtml)
        .split('\n')
        .filter((l) => l.trim() !== '');
      note.items = lines.map((text, i) => ({
        id: randomUUID(),
        text,
        html: '',
        checked: false,
        indent: 0,
        position: `a${i}`,
      }));
      note.bodyHtml = '';
      note.type = 'list';
    } else {
      note.bodyHtml = plainTextToHtml(note.items.map((i) => i.text).join('\n'));
      note.items = [];
      note.type = 'text';
    }
    return note;
  }

  async mergeNotes(noteIds: string[]): Promise<FullNote> {
    this.calls.push('mergeNotes');
    const [targetId, ...sources] = noteIds;
    if (!targetId) throw apiError(400, 'validation_failed', 'noteIds is empty');
    const target = this.editable(targetId);
    for (const id of sources) {
      const source = this.editable(id);
      target.bodyHtml += source.bodyHtml;
      target.items.push(...source.items);
      target.attachments.push(...source.attachments);
      source.trashedAt = new Date().toISOString();
    }
    this.touch(target);
    return target;
  }

  async deleteAllNotes(): Promise<{ deleted: number; left: number; labels: number }> {
    this.calls.push('deleteAllNotes');
    const owned = [...this.notes.values()].filter((n) => n.role === 'owner');
    const left = this.notes.size - owned.length;
    const labels = this.labels.size;
    this.notes.clear();
    this.labels.clear();
    return { deleted: owned.length, left, labels };
  }

  // ---------------------------------------------------------------- versions

  async listVersions(noteId: string): Promise<NoteVersionMeta[]> {
    this.note(noteId);
    return (this.versions.get(noteId) ?? []).map((v) => v.meta);
  }

  async downloadVersion(
    noteId: string,
    versionId: string,
  ): Promise<{ filename: string; content: string }> {
    const version = (this.versions.get(noteId) ?? []).find((v) => v.meta.id === versionId);
    if (!version) throw apiError(404, 'not_found');
    return { filename: 'note.txt', content: version.content };
  }

  async restoreVersion(noteId: string, versionId: string): Promise<FullNote> {
    const version = (this.versions.get(noteId) ?? []).find((v) => v.meta.id === versionId);
    if (!version) throw apiError(404, 'not_found');
    const note = this.editable(noteId);
    note.bodyHtml = plainTextToHtml(version.content);
    return note;
  }

  // ---------------------------------------------------------------- items

  async createItem(noteId: string, input: CreateItemInput): Promise<NoteItem> {
    this.calls.push(`createItem:${input.text ?? ''}`);
    const note = this.editable(noteId);
    const item: NoteItem = {
      id: randomUUID(),
      text: input.text ?? '',
      html: '',
      checked: input.checked ?? false,
      indent: input.indent ?? 0,
      position: `a${note.items.length}`,
    };
    note.items.push(item);
    return item;
  }

  async patchItem(
    noteId: string,
    itemId: string,
    patch: { text?: string; checked?: boolean; indent?: 0 | 1; position?: string },
  ): Promise<ItemPatchResult> {
    const note = this.editable(noteId);
    const item = note.items.find((i) => i.id === itemId);
    if (!item) throw apiError(404, 'not_found');
    Object.assign(item, patch);
    return { item, cascaded: [] };
  }

  async deleteItem(noteId: string, itemId: string): Promise<void> {
    const note = this.editable(noteId);
    note.items = note.items.filter((i) => i.id !== itemId);
  }

  async uncheckAll(noteId: string): Promise<ItemsReplacedResult> {
    const note = this.editable(noteId);
    for (const item of note.items) item.checked = false;
    return { noteId, items: note.items };
  }

  async deleteChecked(noteId: string): Promise<ItemsReplacedResult> {
    const note = this.editable(noteId);
    note.items = note.items.filter((i) => !i.checked);
    return { noteId, items: note.items };
  }

  // ---------------------------------------------------------------- labels

  /** Depth-first, like the real route: a parent is followed by its subtree. */
  async listLabels(): Promise<Label[]> {
    return flattenLabelTree([...this.labels.values()]).map((f) => f.label);
  }

  async createLabel(name: string, parentId: string | null = null): Promise<Label> {
    this.calls.push(`createLabel:${name}`);
    if (parentId !== null && !this.labels.has(parentId)) throw apiError(404, 'not_found');
    // Uniqueness is per sibling group, not per account.
    for (const l of this.labels.values()) {
      if (l.parentId === parentId && l.name.toLowerCase() === name.toLowerCase()) {
        throw apiError(409, 'label_exists', 'Label already exists');
      }
    }
    const label: Label = {
      id: randomUUID(),
      name,
      parentId,
      color: 'default',
      emoji: null,
      position: positionAfter(
        [...this.labels.values()]
          .filter((l) => l.parentId === parentId)
          .map((l) => l.position)
          .sort()
          .at(-1) ?? null,
      ),
      createdAt: new Date().toISOString(),
    };
    this.labels.set(label.id, label);
    return label;
  }

  async renameLabel(id: string, name?: string, parentId?: string | null): Promise<Label> {
    const label = this.labels.get(id);
    if (!label) throw apiError(404, 'not_found');
    if (parentId !== undefined) {
      if (parentId !== null && isLabelDescendant([...this.labels.values()], parentId, id)) {
        throw apiError(400, 'label_cycle', 'Invalid parent label');
      }
      label.parentId = parentId;
    }
    if (name !== undefined) label.name = name;
    return label;
  }

  async mergeLabels(id: string, into: string): Promise<LabelsMerged> {
    const from = this.labels.get(id);
    if (!from || !this.labels.has(into)) throw apiError(404, 'not_found');
    const under = (parentId: string) =>
      [...this.labels.values()].filter((l) => l.parentId === parentId && l.id !== id);
    const merged: LabelsMerged['merged'] = [];
    for (const child of under(id)) {
      const twin = under(into).find((l) => l.name.toLowerCase() === child.name.toLowerCase());
      if (twin) merged.push(...(await this.mergeLabels(child.id, twin.id)).merged);
      else child.parentId = into;
    }
    for (const note of this.notes.values()) {
      if (note.labelIds.includes(id)) {
        note.labelIds = [...new Set(note.labelIds.map((l) => (l === id ? into : l)))];
      }
    }
    this.labels.delete(id);
    merged.push({ from: id, into });
    return { merged, labels: [...this.labels.values()] };
  }

  /** The self-FK cascades server-side; the fake drops the subtree by hand. */
  async deleteLabel(id: string): Promise<void> {
    if (!this.labels.has(id)) throw apiError(404, 'not_found');
    const gone = new Set(labelSubtreeIds([...this.labels.values()], id));
    for (const labelId of gone) this.labels.delete(labelId);
    for (const note of this.notes.values()) {
      note.labelIds = note.labelIds.filter((l) => !gone.has(l));
    }
  }

  async addLabelToNote(noteId: string, labelId: string): Promise<void> {
    this.calls.push('addLabelToNote');
    const note = this.note(noteId);
    if (!this.labels.has(labelId)) throw apiError(404, 'not_found');
    if (!note.labelIds.includes(labelId)) note.labelIds.push(labelId);
  }

  async removeLabelFromNote(noteId: string, labelId: string): Promise<void> {
    const note = this.note(noteId);
    note.labelIds = note.labelIds.filter((l) => l !== labelId);
  }

  // ---------------------------------------------------------------- reminders

  async setReminder(noteId: string, input: SetReminder): Promise<Reminder> {
    this.calls.push(`setReminder:${input.timezone}`);
    const note = this.note(noteId);
    note.reminder = {
      remindAt: input.remindAt,
      allDay: input.allDay ?? false,
      rrule: input.rrule ?? null,
      timezone: input.timezone,
      snoozedUntil: null,
      rangAt: null,
      done: false,
      completedAt: null,
    };
    return note.reminder;
  }

  async deleteReminder(noteId: string): Promise<void> {
    this.note(noteId).reminder = null;
  }

  async snoozeReminder(noteId: string, until: string): Promise<Reminder> {
    const note = this.note(noteId);
    if (!note.reminder) throw apiError(404, 'not_found');
    note.reminder.snoozedUntil = until;
    return note.reminder;
  }

  async completeReminder(noteId: string): Promise<Reminder> {
    const note = this.note(noteId);
    if (!note.reminder) throw apiError(404, 'not_found');
    note.reminder.done = true;
    note.reminder.completedAt = '2026-07-30T18:05:00.000Z';
    return note.reminder;
  }

  async dismissReminder(noteId: string): Promise<void> {
    this.calls.push('dismissReminder');
    if (!this.note(noteId).reminder) throw apiError(404, 'not_found');
  }

  // ---------------------------------------------------------------- search & links

  async search(query: SearchQuery): Promise<SearchResult[]> {
    const q = (query.q ?? '').toLowerCase();
    return [...this.notes.values()]
      .filter((n) => n.trashedAt === null)
      .filter((n) => {
        if (query.type === 'list' && n.type !== 'list') return false;
        if (query.type === 'reminder' && !n.reminder) return false;
        if (query.color && n.color !== query.color) return false;
        if (query.collaborator && !n.collaborators.some((c) => c.userId === query.collaborator))
          return false;
        return (
          q === '' ||
          n.title.toLowerCase().includes(q) ||
          htmlToPlainText(n.bodyHtml).toLowerCase().includes(q) ||
          n.items.some((i) => i.text.toLowerCase().includes(q))
        );
      })
      .map((n) => ({ ...n, headline: q ? `…<b>${q}</b>…` : null }));
  }

  async getLinkPreview(url: string): Promise<LinkPreview> {
    return {
      url,
      status: 'ok',
      title: 'Example',
      description: null,
      siteName: null,
      faviconUrl: null,
      imageUrl: null,
    };
  }

  // ---------------------------------------------------------------- settings

  async getSettings(): Promise<UserSettings> {
    return { ...this.settings };
  }

  async updateSettings(patch: UserSettingsPatch): Promise<UserSettings> {
    this.settings = { ...this.settings, ...patch };
    return { ...this.settings };
  }

  async getStorageUsage(): Promise<StorageUsage> {
    return { ...this.storage };
  }

  // ---------------------------------------------------------------- share link

  async getShareLink(noteId: string): Promise<ShareLink> {
    this.note(noteId);
    return this.shareLinks.get(noteId) ?? { url: null, expiresAt: null };
  }

  async createShareLink(noteId: string, expiresInDays: number | null): Promise<ShareLink> {
    this.note(noteId);
    const link: ShareLink = {
      url: `https://openkeep.test/s/${randomUUID().replaceAll('-', '')}`,
      expiresAt:
        expiresInDays === null
          ? null
          : new Date(Date.now() + expiresInDays * 86_400_000).toISOString(),
    };
    this.shareLinks.set(noteId, link);
    return link;
  }

  async revokeShareLink(noteId: string): Promise<void> {
    this.note(noteId);
    this.shareLinks.delete(noteId);
  }

  // ---------------------------------------------------------------- calendar

  async getCalendarFeed(): Promise<CalendarFeed> {
    return { ...this.calendarFeed };
  }

  async rotateCalendarFeed(): Promise<CalendarFeed> {
    this.calendarFeed = {
      url: `https://openkeep.test/api/calendar/${randomUUID().replaceAll('-', '')}.ics`,
    };
    return { ...this.calendarFeed };
  }

  async revokeCalendarFeed(): Promise<void> {
    this.calendarFeed = { url: null };
  }

  // ---------------------------------------------------------------- collaborators

  async listCollaborators(noteId: string): Promise<Collaborator[]> {
    return this.note(noteId).collaborators;
  }

  async addCollaborator(
    noteId: string,
    email: string,
    role: InviteRole = 'collaborator',
  ): Promise<Collaborator> {
    const note = this.note(noteId);
    const collaborator: Collaborator = {
      userId: randomUUID(),
      email,
      name: email.split('@')[0] ?? email,
      role,
    };
    note.collaborators.push(collaborator);
    return collaborator;
  }

  async setCollaboratorRole(
    noteId: string,
    userId: string,
    role: InviteRole,
  ): Promise<Collaborator> {
    const note = this.note(noteId);
    const collaborator = note.collaborators.find((c) => c.userId === userId);
    if (!collaborator) throw new Error('Collaborator not found');
    collaborator.role = role;
    return collaborator;
  }

  async removeCollaborator(noteId: string, userId: string): Promise<void> {
    const note = this.note(noteId);
    note.collaborators = note.collaborators.filter((c) => c.userId !== userId);
  }

  // ---------------------------------------------------------------- attachments

  private attach(
    noteId: string,
    data: Uint8Array,
    partial: Pick<Attachment, 'kind' | 'mime' | 'filename' | 'hasThumb'> &
      Partial<Pick<Attachment, 'width' | 'height' | 'photoAttachmentId'>>,
  ): Attachment {
    const note = this.editable(noteId);
    const attachment: Attachment = {
      id: randomUUID(),
      width: null,
      height: null,
      photoAttachmentId: null,
      text: null,
      textStatus: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...partial,
    };
    note.attachments.push(attachment);
    this.attachmentData.set(attachment.id, {
      data,
      mime: attachment.mime,
      hasThumb: attachment.hasThumb,
    });
    return attachment;
  }

  async uploadImage(noteId: string, data: Uint8Array, _filename?: string): Promise<Attachment> {
    return this.attach(noteId, data, {
      kind: 'image',
      mime: 'image/png',
      filename: null,
      hasThumb: true,
      width: 1,
      height: 1,
    });
  }

  async uploadAudio(noteId: string, data: Uint8Array, _filename?: string): Promise<Attachment> {
    return this.attach(noteId, data, {
      kind: 'audio',
      mime: 'audio/webm',
      filename: null,
      hasThumb: false,
    });
  }

  async uploadFile(noteId: string, data: Uint8Array, filename: string): Promise<Attachment> {
    return this.attach(noteId, data, {
      kind: 'file',
      mime: 'application/pdf',
      filename,
      hasThumb: false,
    });
  }

  async downloadAttachment(
    id: string,
    variant: 'file' | 'thumb',
  ): Promise<{ data: Uint8Array; mime: string }> {
    const stored = this.attachmentData.get(id);
    if (!stored) throw apiError(404, 'not_found');
    // Server-side a missing thumbnail is a plain 404, not a fallback to the
    // original — the tool is the one that decides to retry.
    if (variant === 'thumb') {
      if (stored.hasThumb === false) throw apiError(404, 'not_found');
      return { data: stored.data, mime: 'image/webp' };
    }
    return { data: stored.data, mime: stored.mime };
  }

  async deleteAttachment(id: string): Promise<void> {
    if (!this.attachmentData.delete(id)) throw apiError(404, 'not_found');
    this.drawings.delete(id);
    for (const note of this.notes.values()) {
      note.attachments = note.attachments.filter((a) => a.id !== id);
    }
  }

  // ---------------------------------------------------------------- drawings

  async getDrawing(attachmentId: string): Promise<DrawingData> {
    const drawing = this.drawings.get(attachmentId);
    if (!drawing) throw apiError(404, 'not_found');
    return drawing;
  }

  async createDrawing(noteId: string, png: Uint8Array, drawing: DrawingData): Promise<Attachment> {
    const attachment = this.attach(noteId, png, {
      kind: 'drawing',
      mime: 'image/png',
      filename: null,
      hasThumb: true,
      width: drawing.width,
      height: drawing.height,
      photoAttachmentId: drawing.photoAttachmentId ?? null,
    });
    this.drawings.set(attachment.id, drawing);
    return attachment;
  }

  async updateDrawing(
    attachmentId: string,
    png: Uint8Array,
    drawing: DrawingData,
  ): Promise<Attachment> {
    if (!this.drawings.has(attachmentId)) throw apiError(404, 'not_found');
    this.drawings.set(attachmentId, drawing);
    this.attachmentData.set(attachmentId, { data: png, mime: 'image/png', hasThumb: true });
    for (const note of this.notes.values()) {
      const existing = note.attachments.find((a) => a.id === attachmentId);
      if (existing) {
        existing.width = drawing.width;
        existing.height = drawing.height;
        existing.updatedAt = new Date().toISOString();
        return existing;
      }
    }
    throw apiError(404, 'not_found');
  }

  // ---------------------------------------------------------------- import/export

  async startExport(): Promise<{ jobId: string }> {
    const job: Job = {
      id: randomUUID(),
      kind: 'export',
      status: 'done',
      progress: 1,
      total: 1,
      error: null,
      summary: null,
      downloadReady: true,
    };
    this.jobs.set(job.id, job);
    return { jobId: job.id };
  }

  async importTakeout(_zip: Uint8Array, _filename?: string): Promise<{ jobId: string }> {
    const job: Job = {
      id: randomUUID(),
      kind: 'import',
      status: 'running',
      progress: 0,
      total: 3,
      error: null,
      summary: null,
      downloadReady: false,
    };
    this.jobs.set(job.id, job);
    return { jobId: job.id };
  }

  async importMarkdown(
    files: MarkdownImportFile[],
  ): Promise<{ imported: number; skipped: number }> {
    this.calls.push(`importMarkdown:${files.length}`);
    let imported = 0;
    let skipped = 0;
    for (const file of files) {
      // `skipped` counts files the importer refused (empty, unparseable) — a
      // wrong extension never reaches here, the route drops it first.
      if (file.text.trim() === '') {
        skipped++;
        continue;
      }
      const [first, ...rest] = file.text.split('\n');
      const heading = /^#{1,6}\s+(.*)$/.exec(first ?? '');
      this.seedNote({
        title: heading ? (heading[1] ?? '') : file.filename.replace(/\.[^.]+$/, ''),
        bodyHtml: plainTextToHtml((heading ? rest : [first ?? '', ...rest]).join('\n').trim()),
      });
      imported++;
    }
    return { imported, skipped };
  }

  async getJob(id: string): Promise<Job> {
    const job = this.jobs.get(id);
    if (!job) throw apiError(404, 'not_found');
    return job;
  }

  async downloadExport(jobId: string): Promise<Uint8Array> {
    await this.getJob(jobId);
    return this.exportZip;
  }
}
