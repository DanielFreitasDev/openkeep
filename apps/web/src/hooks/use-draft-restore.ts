import type { ContentBase, ContentBaseText, FullNote, PatchNoteContent } from '@openkeep/shared';
import { contentHash } from '@openkeep/shared';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api.js';
import {
  clearAckedDraftFields,
  clearDraftItems,
  type DraftItemRow,
  dropUnmade,
  listNoteDraftIds,
  listUnmadeIds,
  readNoteDraft,
  readUnmade,
  removeNoteDraft,
  rowChanges,
  rowId,
  type UnmadeNote,
  unmarkRefusedRow,
} from '../lib/drafts.js';
import {
  type CreateItemVars,
  createOf,
  noteMade,
  noteMutationKeys,
  notesWithQueuedItems,
  type PatchItemVars,
  remakeNote,
  writeNote,
} from '../lib/note-mutation-defaults.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { isPageOpen } from '../lib/page.js';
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
 * 2. Resubmit — once online, re-send whatever the server never acked and make
 *    the notes it does not have: left in the composer, or refused.
 * Acks clear the mirrors. A draft that knows the text it was written on (its
 * base) is resent with it, so the server can merge it with what another device
 * made of the note meanwhile (DECISIONS #75); older drafts keep the timestamp
 * rule — one older than the server copy is dropped.
 */
export function useDraftRestore() {
  const queryClient = useQueryClient();
  const { isSuccess } = useQuery(notesQuery);
  const online = useIsOnline();
  const m = useNoteMutations();
  const labelM = useLabelMutations();
  const reminderM = useReminderMutations();
  const { inviteAll } = useCollaboratorMutations();
  const show = useSnackbarStore((s) => s.show);
  const { t } = useTranslation('common');

  useEffect(() => {
    if (!isSuccess || painted) return;
    painted = true;
    const list = queryClient.getQueryData(notesQuery.queryKey);
    if (!list) return;
    const queuedItems = notesWithQueuedItems(queryClient);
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
      // A list the outbox still has edits of is on the board as they left it.
      if (
        draft.items &&
        !queuedItems.has(id) &&
        draft.items.at > serverAt &&
        note.type === 'list'
      ) {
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

  /** What could only wait for the server to have the note, if it still does. */
  const giveRest = (id: string) => {
    const unmade = readUnmade(id);
    if (!unmade) return;
    dropUnmade(id);
    if (unmade.reminder) reminderM.set.mutate({ noteId: id, body: unmade.reminder });
    inviteAll(id, unmade.invites);
  };

  const resubmit = (list: FullNote[], queuedItems: Set<string>, toMake: UnmadeNote[]) => {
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
      // Written in since it was refused: it is made with all of it, below.
      if (!note && readUnmade(id)) continue;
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
        const { rows, at, refused = [] } = draft.items;
        // When the server's copy is the newer one, only what it refused is news to it.
        const owed = at > serverAt ? rows : rows.filter((row) => refused.includes(rowId(row)));
        if (owed.length === 0 || note.type !== 'list') {
          clearDraftItems(id);
        } else if (!queuedItems.has(id)) {
          for (const itemId of refused) unmarkRefusedRow(id, itemId);
          if (resendRows(queryClient, note, owed)) restoring = true;
          else clearDraftItems(id);
        }
      }
    }

    for (const unmade of toMake) {
      const { id } = unmade.note;
      const note = list.find((n) => n.id === id);
      if (note) {
        // It had got there after all: what is left is to finish the job.
        for (const labelId of unmade.labelIds) {
          if (!note.labelIds.includes(labelId)) {
            labelM.setNoteLabel.mutate({ noteId: id, labelId, on: true });
          }
        }
        giveRest(id);
        continue;
      }
      // Unless the outbox has just tried: it is on its way, or it was refused again.
      if (!createOf(queryClient, id)) {
        remakeNote(queryClient, unmade);
        restoring = true;
      }
      void noteMade(queryClient, id).then(() => giveRest(id));
    }

    if (restoring) show({ message: t('restoringUnsaved') });
  };
  // Read through a ref: the effect below runs once per boot, with whatever the
  // mutation hooks are by then.
  const resubmitRef = useRef(resubmit);
  resubmitRef.current = resubmit;

  useEffect(() => {
    if (!isSuccess || !online || resubmitted) return;
    if (listNoteDraftIds().length === 0 && listUnmadeIds().length === 0) return;
    resubmitted = true;
    // Asked before the server is: by the time it answers they may be delivered.
    const queuedItems = notesWithQueuedItems(queryClient);
    // Compared against the server itself, not the cache: the cache now boots
    // from the local copy (DECISIONS #63), which already shows these edits and
    // would make every draft look delivered.
    void fetchServerNotes()
      .then(async (list) => resubmitRef.current(list, queuedItems, await leftBehind()))
      .catch(() => {
        // Unreachable after all: try again on the next boot.
        resubmitted = false;
      });
  }, [isSuccess, online, queryClient]);
}

/**
 * What a list's mirror holds that the server does not, as writes of the outbox,
 * which drops the mirror once they have landed. False when there is nothing.
 */
function resendRows(
  queryClient: QueryClient,
  note: FullNote,
  rows: readonly DraftItemRow[],
): boolean {
  let sent = false;
  const send = (key: readonly string[], vars: CreateItemVars | PatchItemVars) => {
    sent = true;
    // A refusal says so itself, and keeps the mirror for the next boot.
    writeNote(queryClient, key, vars).catch(() => undefined);
  };
  for (const row of rows) {
    const itemId = rowId(row);
    const item = note.items.find((i) => i.id === itemId);
    const { id, key: _key, ...rest } = row;
    if (item) {
      const patch = rowChanges(row, item);
      if (Object.keys(patch).length > 0) {
        send(noteMutationKeys.patchItem, { noteId: note.id, itemId, patch });
      }
    } else if (id === null && row.text.trim() !== '') {
      send(noteMutationKeys.createItem, { noteId: note.id, item: { ...rest, id: itemId } });
    }
    // With an id and no item: deleted on another device, and gone for good.
  }
  return sent;
}

/**
 * The notes still to be made that nobody is writing by now: one in an open
 * composer, here or in another tab, has more words to come.
 */
async function leftBehind(): Promise<UnmadeNote[]> {
  const all = listUnmadeIds().flatMap((id) => readUnmade(id) ?? []);
  const open = await Promise.all(all.map(({ openIn }) => (openIn ? isPageOpen(openIn) : false)));
  return all.filter((_, i) => !open[i]);
}

/** The corpus as the server has it, with nothing local laid over it. */
const fetchServerNotes = () => api<FullNote[]>('/api/notes');
