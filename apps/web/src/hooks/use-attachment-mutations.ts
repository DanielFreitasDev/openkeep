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
import { discardMedia, enqueueMedia, isLocalMedia, type MediaKind } from '../lib/media-outbox.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { storageQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';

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

  return {
    upload,
    uploadAudio,
    uploadFile,
    remove,
    uploadDrawing,
    updateDrawing,
    transcribe,
    removeTranscript,
  };
}
