import type { Label, LabelsMerged, PatchLabel } from '@openkeep/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api.js';

export const labelsQuery = queryOptions({
  queryKey: ['labels'],
  queryFn: () => api<Label[]>('/api/labels'),
  staleTime: 60_000,
});

export const createLabelApi = (name: string, parentId: string | null = null) =>
  api<Label>('/api/labels', { method: 'POST', body: { name, parentId } });

/** Rename, recolour, re-emoji, reparent and reorder all ride the same PATCH. */
export const patchLabelApi = (id: string, patch: PatchLabel) =>
  api<Label>(`/api/labels/${id}`, { method: 'PATCH', body: patch });

export const mergeLabelsApi = (id: string, into: string) =>
  api<LabelsMerged>(`/api/labels/${id}/merge`, { method: 'POST', body: { into } });

/** Labels that became another one in this page: where a view of theirs leads now. */
export const mergedLabels = new Map<string, string>();

/** The labels a note has once some of them have become others. */
export function labelIdsAfterMerge(
  labelIds: string[],
  merged: readonly { from: string; into: string }[],
): string[] {
  const into = new Map(merged.map((m) => [m.from, m.into]));
  if (!labelIds.some((id) => into.has(id))) return labelIds;
  return [...new Set(labelIds.map((id) => into.get(id) ?? id))];
}

export const deleteLabelApi = (id: string) =>
  api<undefined>(`/api/labels/${id}`, { method: 'DELETE' });

export const addLabelToNoteApi = (noteId: string, labelId: string) =>
  api<undefined>(`/api/notes/${noteId}/labels/${labelId}`, { method: 'PUT' });

export const removeLabelFromNoteApi = (noteId: string, labelId: string) =>
  api<undefined>(`/api/notes/${noteId}/labels/${labelId}`, { method: 'DELETE' });
