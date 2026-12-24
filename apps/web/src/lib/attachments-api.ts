import type { Attachment, DrawingData, ImageTextResult, LinkPreview } from '@openkeep/shared';
import { api, refusal } from './api.js';
import { clientId } from './client-id.js';
import { localMediaUrl } from './media-registry.js';

// `v` cache-busts the immutable URLs when a drawing is re-saved in place. An
// attachment still waiting in the offline media queue is shown from its local
// blob — the file and the thumbnail alike — until the upload lands.
export const attachmentFileUrl = (id: string, v?: string) =>
  localMediaUrl(id) ?? `/api/attachments/${id}/file${v ? `?v=${encodeURIComponent(v)}` : ''}`;
export const attachmentThumbUrl = (id: string, v?: string) =>
  localMediaUrl(id) ?? `/api/attachments/${id}/thumb${v ? `?v=${encodeURIComponent(v)}` : ''}`;

async function postMultipart(
  url: string,
  method: 'POST' | 'PUT',
  fd: FormData,
): Promise<Attachment> {
  const res = await fetch(url, {
    method,
    body: fd,
    headers: { 'x-client-id': clientId },
    credentials: 'same-origin',
  });
  if (!res.ok) throw await refusal(res);
  return (await res.json()) as Attachment;
}

/**
 * `id`, when given, is the client-generated attachment id: the server returns
 * the attachment an earlier attempt already stored instead of adding a second
 * one, which is what makes a retried upload from the offline queue safe.
 */
const withId = (url: string, id?: string, after?: string) => {
  const query = new URLSearchParams({ ...(id ? { id } : {}), ...(after ? { after } : {}) });
  return query.size > 0 ? `${url}?${query}` : url;
};

export function uploadAttachment(noteId: string, file: File, id?: string): Promise<Attachment> {
  const fd = new FormData();
  fd.append('file', file);
  return postMultipart(withId(`/api/notes/${noteId}/attachments`, id), 'POST', fd);
}

/** Browser recordings go to their own route: bigger cap, no image pipeline. */
export function uploadAudioApi(noteId: string, file: File, id?: string): Promise<Attachment> {
  const fd = new FormData();
  fd.append('file', file);
  return postMultipart(withId(`/api/notes/${noteId}/audio`, id), 'POST', fd);
}

/** Any other file: its own route (own byte cap, no image pipeline). */
export function uploadFileApi(noteId: string, file: File, id?: string): Promise<Attachment> {
  const fd = new FormData();
  fd.append('file', file);
  return postMultipart(withId(`/api/notes/${noteId}/files`, id), 'POST', fd);
}

function drawingFormData(file: File, drawing: DrawingData): FormData {
  const fd = new FormData();
  // The JSON field goes before the file: the server reads buffered fields
  // off the file part, and busboy only buffers what it has already seen.
  fd.append('drawing', JSON.stringify(drawing));
  fd.append('file', file);
  return fd;
}

/** `after`: the drawing this one was opened from as a new page; it goes right after it. */
export const uploadDrawingApi = (
  noteId: string,
  file: File,
  drawing: DrawingData,
  { id, after }: { id: string; after?: string | undefined },
) =>
  postMultipart(
    withId(`/api/notes/${noteId}/drawings`, id, after),
    'POST',
    drawingFormData(file, drawing),
  );

export const updateDrawingApi = (attachmentId: string, file: File, drawing: DrawingData) =>
  postMultipart(`/api/attachments/${attachmentId}/drawing`, 'PUT', drawingFormData(file, drawing));

/**
 * A drawing's ink. The service worker keeps what an attachment's address
 * answers, so `v` is not optional here: without it, a drawing opened again
 * would come back as it was before its last edits, to be saved over them.
 */
export const drawingDataUrl = (attachmentId: string, v: string) =>
  `/api/attachments/${attachmentId}/drawing?v=${encodeURIComponent(v)}`;
export const fetchDrawingData = (attachmentId: string, v: string) =>
  api<DrawingData>(drawingDataUrl(attachmentId, v));

export const deleteAttachmentApi = (id: string) =>
  api<undefined>(`/api/attachments/${id}`, { method: 'DELETE' });

/** Keep's "Grab image text": every image's words, in display order (read now if need be). */
export const grabImageTextApi = (noteId: string) =>
  api<ImageTextResult>(`/api/notes/${noteId}/image-text`, { method: 'POST' });

/** Transcribe a recording again; answers `pending`, the words arrive by realtime. */
export const requestTranscriptApi = (id: string) =>
  api<Attachment>(`/api/attachments/${id}/transcript`, { method: 'POST' });

export const removeTranscriptApi = (id: string) =>
  api<Attachment>(`/api/attachments/${id}/transcript`, { method: 'DELETE' });

export const fetchLinkPreview = (url: string) =>
  api<LinkPreview>(`/api/link-previews?url=${encodeURIComponent(url)}`);
