import type {
  CreateNote,
  FullNote,
  NoteContentResult,
  NoteStateResult,
  NoteVersionMeta,
  PatchNoteContent,
  PatchNoteState,
} from '@openkeep/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api.js';
import { applyNotesOverlays } from './notes-overlay.js';

/**
 * Whether the server has answered the corpus fetch since this page loaded.
 * Until then the corpus may be the device's own copy (local-persist.ts puts it
 * in place before the first fetch), which can predate a note made on another
 * device or through the API — see `useNotesCorpus`.
 */
let corpusFromServer = false;
export const corpusConfirmedByServer = () => corpusFromServer;

/** The corpus: ALL notes (active + archived + trashed) in one cache entry. */
export const notesQuery = queryOptions({
  queryKey: ['notes'],
  queryFn: async ({ client }) => {
    const notes = await api<FullNote[]>('/api/notes');
    corpusFromServer = true;
    return applyNotesOverlays(notes, client);
  },
  staleTime: 30_000,
});

export const createNote = (input: CreateNote & { id: string }) =>
  api<FullNote>('/api/notes', { method: 'POST', body: input });

export const patchNoteContent = (id: string, patch: PatchNoteContent) =>
  api<NoteContentResult>(`/api/notes/${id}`, { method: 'PATCH', body: patch });

export const patchNoteState = (id: string, patch: PatchNoteState) =>
  api<NoteStateResult>(`/api/notes/${id}/state`, { method: 'PATCH', body: patch });

export const trashNote = (id: string) =>
  api<FullNote>(`/api/notes/${id}/trash`, { method: 'POST' });

export const restoreNote = (id: string) =>
  api<FullNote>(`/api/notes/${id}/restore`, { method: 'POST' });

export const deleteNoteForever = (id: string) =>
  api<undefined>(`/api/notes/${id}`, { method: 'DELETE' });

export const emptyTrash = () =>
  api<{ deleted: number }>('/api/notes/trash/empty', { method: 'POST' });

export const copyNote = (id: string) => api<FullNote>(`/api/notes/${id}/copy`, { method: 'POST' });

/** `keepText`: add a checklist under the text instead of converting it (DECISIONS #72). */
export const convertNote = (id: string, to: 'text' | 'list', keepText?: boolean) =>
  api<FullNote>(`/api/notes/${id}/convert`, {
    method: 'POST',
    body: keepText ? { to, keepText } : { to },
  });

/** First id survives (keeps its id and state); the rest are folded in + trashed. */
export const mergeNotes = (noteIds: string[]) =>
  api<FullNote>('/api/notes/merge', { method: 'POST', body: { noteIds } });

export const listVersions = (id: string) => api<NoteVersionMeta[]>(`/api/notes/${id}/versions`);

export const restoreVersion = (id: string, versionId: string) =>
  api<FullNote>(`/api/notes/${id}/versions/${versionId}/restore`, { method: 'POST' });

export const versionDownloadUrl = (id: string, versionId: string) =>
  `/api/notes/${id}/versions/${versionId}/download`;
