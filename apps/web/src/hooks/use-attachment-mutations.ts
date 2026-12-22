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
import { formatBytes } from '../lib/bytes.js';
import { clientId } from '../lib/client-id.js';
import { discardMedia, enqueueMedia, isLocalMedia, type MediaKind } from '../lib/media-outbox.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { storageQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';

/** How long Keep's "Image deleted" stays up with its Undo (measured: about ten seconds). */
const PICTURE_UNDO_MS = 10_000;

/**
 * Pictures removed but not yet deleted on the server: Keep's Undo puts them
 * back. Module-wide, so closing the note does not lose them; the page going
 * away sends what is left at once.
 */
const pendingRemovals = new Map<number, { ids: string[]; timer: ReturnType<typeof setTimeout> }>();
let removalSeq = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const [seq, pending] of pendingRemovals) {
      clearTimeout(pending.timer);
      pendingRemovals.delete(seq);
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
  const { t, i18n } = useTranslation('notes');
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
   * A refused upload says why in the snackbar. The server's own detail is
   * English (it has no locale), so the one refusal a person can actually act on
   * — the account being full — is re-said here in their language, with the
   * ceiling read from the storage query rather than parsed back out of prose.
   */
  const uploadFailedToast = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'storage_quota_exceeded') {
      const quota = queryClient.getQueryData(storageQuery.queryKey)?.quotaBytes ?? null;
      void invalidateStorage();
      show({
        message:
          quota === null
            ? t('storageFull')
            : t('storageFullOf', { quota: formatBytes(quota, i18n.language) }),
      });
      return;
    }
    show({
      message:
        err instanceof ApiError && err.problem.detail ? err.problem.detail : t('uploadFailed'),
    });
  };

  /**
   * Pictures, recordings and files all go through the offline media queue
   * (DECISIONS #63): stored as a Blob in the account's database, shown from
   * the local copy, uploaded exactly once when the note exists on the server
   * and the connection allows — and still there after a reload, a closed
   * browser or an interrupted upload. Refusals (a full account, an
   * unsupported file) are reported by the queue itself.
   */
  const enqueue = (kind: MediaKind) => ({
    mutate: ({ noteId, file }: { noteId: string; file: File }) =>
      void enqueueMedia(queryClient, { noteId, kind, file }),
  });
  const upload = enqueue('image');
  const uploadAudio = enqueue('audio');
  const uploadFile = enqueue('file');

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
    onError: uploadFailedToast,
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
    onError: uploadFailedToast,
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
   * Undo for ten seconds, which puts everything back in its place. The server
   * is told when that time is up.
   */
  const removeWithUndo = (noteId: string, ids: string[], message: string) => {
    const before = queryClient
      .getQueryData(notesQuery.queryKey)
      ?.find((n) => n.id === noteId)?.attachments;
    if (!before) return;
    const removed = before.filter((a) => ids.includes(a.id));
    setNote(noteId, (n) => ({ attachments: n.attachments.filter((a) => !ids.includes(a.id)) }));
    removalSeq += 1;
    const seq = removalSeq;
    const commit = () => {
      const pending = pendingRemovals.get(seq);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingRemovals.delete(seq);
      for (const id of ids) remove.mutate({ noteId, attachmentId: id });
    };
    const timer = setTimeout(commit, PICTURE_UNDO_MS);
    pendingRemovals.set(seq, { ids, timer });
    show({
      message,
      actionLabel: t('common:undo'),
      durationMs: PICTURE_UNDO_MS,
      // Closed by hand: no Undo coming, so the server hears now.
      onDismiss: commit,
      onAction: () => {
        const pending = pendingRemovals.get(seq);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingRemovals.delete(seq);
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
