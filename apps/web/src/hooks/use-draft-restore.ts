import type { ContentBase, ContentBaseText, FullNote, PatchNoteContent } from '@openkeep/shared';
import { contentHash } from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, api } from '../lib/api.js';
import {
  clearAckedDraftFields,
  clearComposerDraft,
  clearDraftItems,
  listNoteDraftIds,
  readComposerDraft,
  readNoteDraft,
  removeNoteDraft,
} from '../lib/drafts.js';
import { createItemApi, patchItemApi } from '../lib/items-api.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useCollaboratorMutations } from './use-collaborator-mutations.js';
import { useLabelMutations } from './use-label-mutations.js';
import { useNoteMutations } from './use-note-mutations.js';
import { useIsOnline } from './use-online.js';
import { useReminderMutations } from './use-reminder-mutations.js';

// Once per page load (survives StrictMode remounts).
let painted = false;
let resubmitted = false;

const CONTENT_FIELDS = ['title', 'bodyHtml'] as const;

/**
 * Boot-time draft recovery, two phases:
 * 1. Paint — merge surviving drafts over the cached corpus so the user sees
 *    their text immediately (works offline over the locally persisted corpus).
 * 2. Resubmit — once online, re-send whatever the server never acked and
 *    recreate a composer note that never landed (409 = it did; finish up).
 * Acks clear the mirrors. A draft that knows the server version it was made on
 * (its base) is resent with it, so a note another device changed meanwhile
 * keeps that text and files this one in version history (DECISIONS #63);
 * older drafts keep the timestamp rule — one older than the server copy is
 * dropped.
 */
export function useDraftRestore() {
  const queryClient = useQueryClient();
  const { isSuccess } = useQuery(notesQuery);
  const online = useIsOnline();
  const m = useNoteMutations();
  const labelM = useLabelMutations();
  const reminderM = useReminderMutations();
  const collaboratorM = useCollaboratorMutations();
  const show = useSnackbarStore((s) => s.show);
  const { t } = useTranslation('common');

  useEffect(() => {
    if (!isSuccess || painted) return;
    painted = true;
    const list = queryClient.getQueryData(notesQuery.queryKey);
    if (!list) return;
    for (const id of listNoteDraftIds()) {
      const draft = readNoteDraft(id);
      const note = list.find((n) => n.id === id);
      if (!draft || !note || note.trashedAt) continue;
      const serverAt = Date.parse(note.updatedAt);
      const patch: Record<string, unknown> = {};
      for (const field of CONTENT_FIELDS) {
        const entry = draft.fields[field];
        if (!entry || entry.value === note[field]) continue;
        // With a base, paint only over the version the draft was made on: a
        // copy that moved since is a conflict, and the resend settles it.
        const current = entry.base ? contentHash(note[field]) === entry.base : entry.at > serverAt;
        if (current) patch[field] = entry.value;
      }
      if (draft.items && draft.items.at > serverAt && note.type === 'list') {
        // Uncreated rows borrow their client key as a provisional item id.
        patch.items = draft.items.rows.map((r) => ({
          id: r.id ?? r.key,
          text: r.text,
          html: r.html ?? '',
          checked: r.checked,
          indent: r.indent,
          position: r.position,
        }));
      }
      if (Object.keys(patch).length > 0) {
        queryClient.setQueryData(notesQuery.queryKey, (old: FullNote[] | undefined) =>
          mergeNote(old, id, patch),
        );
      }
    }
  }, [isSuccess, queryClient]);

  const resubmit = (list: FullNote[]) => {
    let restoring = false;

    // Fields already inside a queued (outbox) content patch need no resend.
    const queuedFields = new Map<string, Set<string>>();
    for (const mu of queryClient.getMutationCache().getAll()) {
      if (mu.state.status !== 'pending') continue;
      const key = mu.options.mutationKey;
      if (!Array.isArray(key) || key[1] !== 'patchContent') continue;
      const vars = mu.state.variables as { id?: string; patch?: PatchNoteContent } | undefined;
      if (!vars?.id || !vars.patch) continue;
      const fields = queuedFields.get(vars.id) ?? new Set<string>();
      for (const field of Object.keys(vars.patch)) fields.add(field);
      queuedFields.set(vars.id, fields);
    }

    for (const id of listNoteDraftIds()) {
      const draft = readNoteDraft(id);
      if (!draft) continue;
      const note = list.find((n) => n.id === id);
      if (!note || note.trashedAt) {
        removeNoteDraft(id);
        continue;
      }
      const serverAt = Date.parse(note.updatedAt);

      const patch: PatchNoteContent = {};
      const base: ContentBase = {};
      const baseText: ContentBaseText = {};
      for (const field of CONTENT_FIELDS) {
        const entry = draft.fields[field];
        if (!entry) continue;
        if (entry.value === note[field]) {
          // Acked meanwhile.
          clearAckedDraftFields(id, { [field]: entry.value }, entry.at);
        } else if (entry.base) {
          // The server decides: applied if its copy is still the one this
          // draft was made on, merged with the other edit if it moved since.
          if (!queuedFields.get(id)?.has(field)) {
            patch[field] = entry.value;
            base[field] = entry.base;
            if (entry.baseText !== undefined) baseText[field] = entry.baseText;
          }
        } else if (entry.at <= serverAt) {
          // A draft from before bases existed: the older timestamp rule.
          clearAckedDraftFields(id, { [field]: entry.value }, entry.at);
        } else if (!queuedFields.get(id)?.has(field)) {
          patch[field] = entry.value;
        }
      }
      if (Object.keys(patch).length > 0) {
        m.patchContent.mutate(
          Object.keys(base).length > 0
            ? { id, patch, base, ...(Object.keys(baseText).length > 0 ? { baseText } : {}) }
            : { id, patch },
        );
        restoring = true;
      }

      if (draft.items) {
        if (draft.items.at <= serverAt || note.type !== 'list') {
          clearDraftItems(id);
        } else {
          restoring = true;
          const ops = draft.items.rows.map((row) =>
            row.id
              ? patchItemApi(id, row.id, {
                  text: row.text,
                  // Drafts from before rich items carry no html: their text
                  // alone keeps whatever block the item has.
                  ...(row.html !== undefined ? { html: row.html } : {}),
                  checked: row.checked,
                  indent: row.indent,
                  position: row.position,
                }).catch((err: unknown) => {
                  // A remotely deleted row is gone for good — not a failure.
                  if (err instanceof ApiError && err.status === 404) return null;
                  throw err;
                })
              : row.text.trim() === ''
                ? Promise.resolve(null)
                : createItemApi(id, {
                    text: row.text,
                    ...(row.html !== undefined ? { html: row.html } : {}),
                    checked: row.checked,
                    indent: row.indent,
                    position: row.position,
                  }),
          );
          void Promise.allSettled(ops).then((results) => {
            if (results.every((r) => r.status === 'fulfilled')) {
              clearDraftItems(id);
              void queryClient.invalidateQueries({ queryKey: notesQuery.queryKey });
            }
          });
        }
      }
    }

    const composer = readComposerDraft();
    if (composer) {
      const applyExtras = () => {
        for (const labelId of composer.labelIds)
          labelM.setNoteLabel.mutate({ noteId: composer.note.id, labelId, on: true });
        if (composer.reminder)
          reminderM.set.mutate({ noteId: composer.note.id, body: composer.reminder });
        for (const inv of composer.invites)
          collaboratorM.invite.mutate({
            noteId: composer.note.id,
            email: inv.email,
            role: inv.role,
          });
        clearComposerDraft();
      };
      if (list.some((n) => n.id === composer.note.id)) {
        applyExtras();
      } else {
        restoring = true;
        m.create
          .mutateAsync(composer.note)
          .then(applyExtras)
          .catch((err: unknown) => {
            // 409: the create landed before the reload — just finish the job.
            if (err instanceof ApiError && err.status === 409) applyExtras();
            // Anything else keeps the draft for the next boot; onError toasted.
          });
      }
    }

    if (restoring) show({ message: t('restoringUnsaved') });
  };
  // Read through a ref: the effect below runs once per boot, with whatever the
  // mutation hooks are by then.
  const resubmitRef = useRef(resubmit);
  resubmitRef.current = resubmit;

  useEffect(() => {
    if (!isSuccess || !online || resubmitted) return;
    if (listNoteDraftIds().length === 0 && !readComposerDraft()) return;
    resubmitted = true;
    // Compared against the server itself, not the cache: the cache now boots
    // from the local copy (DECISIONS #63), which already shows these edits and
    // would make every draft look delivered.
    void fetchServerNotes()
      .then((list) => resubmitRef.current(list))
      .catch(() => {
        // Unreachable after all: try again on the next boot.
        resubmitted = false;
      });
  }, [isSuccess, online]);
}

/** The corpus as the server has it, with nothing local laid over it. */
const fetchServerNotes = () => api<FullNote[]>('/api/notes');
