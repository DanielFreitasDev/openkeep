import type { Attachment, DrawingData, FullNote } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../lib/api.js';
import {
  deleteAttachmentApi,
  removeTranscriptApi,
  requestTranscriptApi,
  updateDrawingApi,
  uploadDrawingApi,
} from '../lib/attachments-api.js';
import { clientId } from '../lib/client-id.js';
import {
  discardMedia,
  enqueueMedia,
  isLocalMedia,
  type MediaKind,
  refusalMessage,
} from '../lib/media-outbox.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { checkPictures, type PictureSize, refusedPicture } from '../lib/pictures.js';
import { storageQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';

/**
 * Pictures removed but not yet deleted on the server: Keep's Undo puts them
 * back. Module-wide, so closing the note does not lose them; the page going
 * away sends what is left at once.
 */
const pendingRemovals = new Set<{ ids: string[] }>();
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const pending of pendingRemovals) {
      pendingRemovals.delete(pending);
      for (const id of pending.ids) {
        void fetch(`/api/attachments/${id}`, {
          method: 'DELETE',
          keepalive: true,
          credentials: 'same-origin',
          headers: { 'x-client-id': clientId },
        }).catch(() => undefined);
      }
    }
  });
}

export function useAttachmentMutations() {
  const queryClient = useQueryClient();
  const { t } = useTranslation('notes');
  const show = useSnackbarStore((s) => s.show);

  // Every upload moves the account's disk usage, and Settings shows it.
  const invalidateStorage = () =>
    queryClient.invalidateQueries({ queryKey: storageQuery.queryKey });

  const setNote = (noteId: string, fn: (n: FullNote) => Partial<FullNote>) =>
    queryClient.setQueryData(notesQuery.queryKey, (old) => {
      const note = old?.find((n) => n.id === noteId);
      if (!old || !note) return old;
      return mergeNote(old, noteId, fn(note));
    });

  const drawingFailed = (err: unknown) =>
    show({
      message:
        err instanceof ApiError ? refusalMessage(queryClient, err, 'drawing') : t('uploadFailed'),
    });

  /**
   * Pictures, recordings and files all go through the offline media queue
   * (DECISIONS #63): stored as a Blob in the account's database, shown from
   * the local copy, uploaded exactly once when the note exists on the server
   * and the connection allows — and still there after a reload, a closed
   * browser or an interrupted upload. Refusals (a full account, an
   * unsupported file) are reported by the queue itself.
   */
  const enqueue = (kind: MediaKind) => ({
    mutate: (vars: { noteId: string; file: File; size?: PictureSize | null }) =>
      void enqueueMedia(queryClient, { ...vars, kind }),
  });
  const upload = enqueue('image');
  const uploadAudio = enqueue('audio');
  const uploadFile = enqueue('file');

  /**
   * Pictures picked, dropped or pasted for a note (MATRIX PIC-01). As in Keep,
   * the good ones go in and one message covers the files that are not. Answers
   * how many went in.
   */
  const addPictures = async (noteId: string, files: Iterable<File>): Promise<number> => {
    const { pictures, refused } = await checkPictures(files);
    for (const picture of pictures) upload.mutate({ noteId, ...picture });
    if (refused) show({ message: refusedPicture() });
    return pictures.length;
  };

  const remove = useMutation({
    mutationFn: async ({ noteId, attachmentId }: { noteId: string; attachmentId: string }) => {
      // Never uploaded: removing it is a local affair.
      if (isLocalMedia(attachmentId)) return discardMedia(queryClient, noteId, attachmentId);
      return deleteAttachmentApi(attachmentId);
    },
    onMutate: ({ noteId, attachmentId }) =>
      setNote(noteId, (n) => ({ attachments: n.attachments.filter((a) => a.id !== attachmentId) })),
    onSuccess: () => invalidateStorage(),
  });

  const uploadDrawing = useMutation({
    mutationFn: ({ noteId, file, drawing }: { noteId: string; file: File; drawing: DrawingData }) =>
      uploadDrawingApi(noteId, file, drawing),
    onSuccess: (attachment, { noteId }) => {
      setNote(noteId, (n) => ({ attachments: [...n.attachments, attachment] }));
      void invalidateStorage();
    },
    onError: drawingFailed,
  });

  const updateDrawing = useMutation({
    mutationFn: ({
      attachmentId,
      file,
      drawing,
    }: {
      noteId: string;
      attachmentId: string;
      file: File;
      drawing: DrawingData;
    }) => updateDrawingApi(attachmentId, file, drawing),
    onSuccess: (attachment, { noteId }) => {
      setNote(noteId, (n) => ({
        attachments: n.attachments.map((a) => (a.id === attachment.id ? attachment : a)),
      }));
      void invalidateStorage();
    },
    onError: drawingFailed,
  });

  /** A transcript action answers with the row as it now stands; it replaces the cached one. */
  const replaceAttachment = (noteId: string, attachment: Attachment) =>
    setNote(noteId, (n) => ({
      attachments: n.attachments.map((a) => (a.id === attachment.id ? attachment : a)),
    }));

  const transcribe = useMutation({
    mutationFn: ({ attachmentId }: { noteId: string; attachmentId: string }) =>
      requestTranscriptApi(attachmentId),
    onSuccess: (attachment, { noteId }) => replaceAttachment(noteId, attachment),
    onError: () => show({ message: t('transcriptFailed') }),
  });

  const removeTranscript = useMutation({
    mutationFn: ({ attachmentId }: { noteId: string; attachmentId: string }) =>
      removeTranscriptApi(attachmentId),
    onSuccess: (attachment, { noteId }) => replaceAttachment(noteId, attachment),
    onError: () => show({ message: t('common:saveFailed') }),
  });

  /**
   * Keep's "Remove image": the picture (with the photo a drawing replaced,
   * when that goes too) leaves the note at once and "Image deleted" offers
   * Undo, which puts everything back in its place. The server is told once
   * that offer is gone.
   */
  const removeWithUndo = (noteId: string, ids: string[], message: string) => {
    const before = queryClient
      .getQueryData(notesQuery.queryKey)
      ?.find((n) => n.id === noteId)?.attachments;
    if (!before) return;
    const removed = before.filter((a) => ids.includes(a.id));
    setNote(noteId, (n) => ({ attachments: n.attachments.filter((a) => !ids.includes(a.id)) }));
    const pending = { ids };
    pendingRemovals.add(pending);
    show({
      message,
      actionLabel: t('common:undo'),
      onGone: () => {
        if (!pendingRemovals.delete(pending)) return;
        for (const id of ids) remove.mutate({ noteId, attachmentId: id });
      },
      onAction: () => {
        if (!pendingRemovals.delete(pending)) return;
        // Back where they were, among whatever the note holds now.
        setNote(noteId, (n) => {
          const order = before.map((a) => a.id);
          const merged = [
            ...n.attachments,
            ...removed.filter((r) => !n.attachments.some((a) => a.id === r.id)),
          ];
          return {
            attachments: merged.sort((a, b) => {
              const ia = order.indexOf(a.id);
              const ib = order.indexOf(b.id);
              return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
            }),
          };
        });
      },
    });
  };

  return {
    addPictures,
    upload,
    uploadAudio,
    uploadFile,
    remove,
    removeWithUndo,
    uploadDrawing,
    updateDrawing,
    transcribe,
    removeTranscript,
  };
}
