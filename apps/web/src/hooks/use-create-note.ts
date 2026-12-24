import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { newPageAddress } from '../lib/drawing-pages.js';
import { useAttachmentMutations } from './use-attachment-mutations.js';
import { useLabelMutations } from './use-label-mutations.js';
import { useNoteMutations } from './use-note-mutations.js';

interface CreateOpts {
  labelId?: string;
  files?: File[];
  title?: string;
  bodyHtml?: string;
  /** Checklist rows, for a list born with content ("Help me create a list" on the phone). */
  items?: string[];
  /** Route to land on; defaults to the current one. The share target leaves `/share`. */
  to?: string;
  replace?: boolean;
  /** Open the editor with the microphone already armed (the FAB's "Recording"). */
  record?: boolean;
  /** Open its first drawing, over the editor ("New note with drawing"). */
  draw?: boolean;
}

/**
 * Start a note from a template.
 *
 * It is the copy the app already makes from any note — the flag lives on the
 * membership and a copy gets a fresh one, so the new note is an ordinary note
 * by construction and nothing has to be un-templated afterwards. The landing
 * is always the board: the note that was just made is not on the shelf the
 * click came from, and closing the editor should show it where it now lives.
 *
 * The id comes from the server (a copy is one round trip, not an optimistic
 * insert), so the editor opens when the copy lands rather than right away.
 */
export function useNoteFromTemplate() {
  const navigate = useNavigate();
  const m = useNoteMutations();

  return useCallback(
    (templateId: string) => {
      m.copy.mutate(templateId, {
        onSuccess: (note) =>
          void navigate({
            to: '/',
            search: (old: Record<string, unknown>) => ({ ...old, note: note.id, new: undefined }),
            resetScroll: false,
          }),
      });
    },
    [navigate, m],
  );
}

/**
 * Create a note optimistically and open it in the full-screen editor.
 * Shared by the mobile FAB, the app shortcuts (`?compose=`) and the share
 * target (`/share`) so every entry point produces exactly the same note.
 */
export function useCreateAndOpenNote() {
  const navigate = useNavigate();
  const m = useNoteMutations();
  const labelM = useLabelMutations();
  const attachmentM = useAttachmentMutations();

  return useCallback(
    (type: 'text' | 'list', opts?: CreateOpts) => {
      const id = m.newNoteId();
      const files = opts?.files ?? [];
      const title = opts?.title ?? '';
      const bodyHtml = opts?.bodyHtml ?? '';
      const items = (opts?.items ?? []).map((text) => ({
        text,
        checked: false,
        indent: 0 as const,
      }));
      void m.create
        .mutateAsync({
          id,
          type,
          title,
          bodyHtml,
          items,
          pinned: false,
          color: 'default',
          background: 'none',
        })
        // The mutation's registered onError already toasts and offers the
        // retry; this only keeps the rejection from escaping as an unhandled
        // one, since nothing here awaits the result.
        .catch(() => null);
      if (opts?.labelId)
        labelM.setNoteLabel.mutate({ noteId: id, labelId: opts.labelId, on: true });
      // The media queue holds each file (persisted, shown from the local
      // copy) until the create has landed — offline that is a paused outbox
      // entry — and only then uploads it to the note.
      if (files.length > 0) void attachmentM.addPictures(id, files);
      // A note born with content is intentional — never mark it `new` (which
      // discards it on close), or the empty-note check could race a
      // still-uploading attachment or throw away what was shared in.
      const bornEmpty = files.length === 0 && title === '' && bodyHtml === '' && items.length === 0;
      void navigate({
        to: opts?.to ?? '.',
        search: (old: Record<string, unknown>) => ({
          ...old,
          note: id,
          // A note opened to record starts empty and stays `new`: a take that
          // is never made (permission refused, or the user changes their mind)
          // should leave nothing behind, exactly like an untouched note.
          new: bornEmpty ? true : undefined,
          compose: undefined,
          record: opts?.record ? true : undefined,
          ...(opts?.draw ? newPageAddress() : {}),
        }),
        replace: opts?.replace,
        resetScroll: false,
      });
      return id;
    },
    [navigate, m, labelM, attachmentM],
  );
}
