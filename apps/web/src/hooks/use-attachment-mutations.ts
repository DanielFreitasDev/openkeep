import type { Attachment, FullNote } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  deleteAttachmentApi,
  removeTranscriptApi,
  requestTranscriptApi,
} from '../lib/attachments-api.js';
import { clientId } from '../lib/client-id.js';
import {
  discardMedia,
  drain,
  enqueueMedia,
  type MediaKind,
  mediaRecord,
  storeMedia,
} from '../lib/media-outbox.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { checkPictures, type PictureSize, refusedPicture } from '../lib/pictures.js';
import { storageQuery } from '../lib/queries.js';
import { holdRemoval, takeHeldRemovals } from '../lib/removals.js';
import { useSnackbarStore } from '../stores/snackbar.js';

// Keep's Undo puts a removed picture back, so the server only hears of it once
// that offer is gone. The page going away sends what is left at once.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const id of takeHeldRemovals()) {
      void fetch(`/api/attachments/${id}`, {
        method: 'DELETE',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'x-client-id': clientId },
      }).catch(() => undefined);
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

  /**
   * Pictures, recordings and files all go through the offline media queue
   * (DECISIONS #63): stored as a Blob in the account's database, shown from
   * the local copy, uploaded exactly once when the note exists on the server
   * and the connection allows — and still there after a reload, a closed
   * browser or an interrupted upload. Refusals (a full account, an
   * unsupported file) are reported by the queue itself.
   */
  const enqueue = (kind: Exclude<MediaKind, 'drawing'>) => ({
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
      const waiting = mediaRecord(attachmentId);
      if (waiting) await discardMedia(queryClient, noteId, attachmentId);
      // One the server never had is a local affair.
      if (!waiting || waiting.update) await deleteAttachmentApi(attachmentId);
    },
    onMutate: ({ noteId, attachmentId }) =>
      setNote(noteId, (n) => ({ attachments: n.attachments.filter((a) => a.id !== attachmentId) })),
    onSuccess: () => invalidateStorage(),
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
   * Undo, which puts everything back in its place (`onBack` hears of it). The
   * server is told once that offer is gone.
   */
  const removeWithUndo = (
    noteId: string,
    ids: string[],
    message: string,
    onBack?: () => void,
  ): void => {
    const before = queryClient
      .getQueryData(notesQuery.queryKey)
      ?.find((n) => n.id === noteId)?.attachments;
    if (!before) return;
    const removed = before.filter((a) => ids.includes(a.id));
    const hold = holdRemoval(ids);
    for (const id of ids) void storeMedia(id, false);
    setNote(noteId, (n) => ({ attachments: n.attachments.filter((a) => !ids.includes(a.id)) }));
    show({
      message,
      actionLabel: t('common:undo'),
      onGone: () => {
        if (!hold.waiting()) return;
        // Held until the server has answered: a refetch must not bring them back.
        void Promise.allSettled(
          ids.map((attachmentId) => remove.mutateAsync({ noteId, attachmentId })),
        ).then(hold.release);
      },
      onAction: () => {
        if (!hold.waiting()) return;
        hold.release();
        for (const id of ids) void storeMedia(id, true);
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
        // One that had still to be sent goes now.
        void drain();
        onBack?.();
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
    transcribe,
    removeTranscript,
  };
}
