import type {
  AiListResult,
  AiNoteAction,
  AiNoteActionResult,
  AiStatus,
  FullNote,
  LabelSuggestion,
} from '@openkeep/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api.js';

/** What the instance's provider can do (no opt-in implied). */
export const aiStatusQuery = queryOptions({
  queryKey: ['ai-status'],
  queryFn: () => api<AiStatus>('/api/ai/status'),
  staleTime: 5 * 60_000,
});

/** A summary or title proposal for one note; nothing is written. */
export const runNoteAction = (noteId: string, action: AiNoteAction, signal?: AbortSignal) =>
  api<AiNoteActionResult>(`/api/notes/${noteId}/ai`, {
    method: 'POST',
    body: { action },
    signal,
  });

/** "Help me create a list": a request in, a draft checklist out. */
export const draftList = (prompt: string, signal?: AbortSignal) =>
  api<AiListResult>('/api/ai/list', { method: 'POST', body: { prompt }, signal });

export const labelSuggestions = (noteId: string, signal?: AbortSignal) =>
  api<LabelSuggestion[]>(`/api/notes/${noteId}/label-suggestions`, { signal });

/** The server's hybrid search: word matches and notes close in meaning, fused. */
export const semanticSearch = (
  params: Record<string, string | undefined>,
  signal?: AbortSignal,
) => {
  const query = new URLSearchParams({ semantic: 'true' });
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return api<FullNote[]>(`/api/search?${query}`, { signal });
};
