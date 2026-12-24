import type {
  CreateItemInput,
  ItemPatchResult,
  ItemsReplacedResult,
  NoteItem,
  PatchItemInput,
} from '@openkeep/shared';
import { api } from './api.js';

export const createItemApi = (noteId: string, input: CreateItemInput) =>
  api<NoteItem>(`/api/notes/${noteId}/items`, { method: 'POST', body: input });

export const patchItemApi = (noteId: string, itemId: string, patch: PatchItemInput) =>
  api<ItemPatchResult>(`/api/notes/${noteId}/items/${itemId}`, { method: 'PATCH', body: patch });

export const deleteItemApi = (noteId: string, itemId: string) =>
  api<undefined>(`/api/notes/${noteId}/items/${itemId}`, { method: 'DELETE' });

export const uncheckAllApi = (noteId: string) =>
  api<ItemsReplacedResult>(`/api/notes/${noteId}/uncheck-all`, { method: 'POST' });

export const deleteCheckedApi = (noteId: string) =>
  api<ItemsReplacedResult>(`/api/notes/${noteId}/delete-checked`, { method: 'POST' });
