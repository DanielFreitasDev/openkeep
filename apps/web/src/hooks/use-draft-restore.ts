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
  pagesOf,
  readNoteDraft,
  readUnmade,
  removeNoteDraft,
  rowChanges,
  rowId,
  unmarkRefusedRow,
} from '../lib/drafts.js';
import { useTakeovers } from '../lib/local-persist.js';
import {
  type CreateItemVars,
  createOf,
  noteMutationKeys,
  noteReady,
  notesWithQueuedItems,
  type PatchItemVars,
  remakeNote,
  writeNote,
} from '../lib/note-mutation-defaults.js';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { PAGE, speaksFor, takeOver } from '../lib/page.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useGiveRest } from './use-give-rest.js';
import { useNoteMutations } from './use-note-mutations.js';
import { useIsOnline } from './use-online.js';

// Once per page load (survives StrictMode remounts), and what was left is sent
// again each time this page has taken over from another (`useTakeovers`).
let painted = false;
let resubmitted = -1;

/** Written in a page that is gone, for this one to send: what is typed here goes by itself. */
const isLeft = (page: string | undefined) => page !== PAGE && speaksFor(page);

/** What was left here, as it stood when the server was asked for its notes. */
const leftHere = (qc: QueryClient) => ({
  queuedItems: notesWithQueuedItems(qc),
  drafts: listNoteDraftIds(),
  unmade: listUnmadeIds(),
  /** Not in the server's list because it was not made then: the others were deleted. */
  toMake: new Set(listUnmadeIds().filter((id) => !readUnmade(id)?.made)),
});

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
  const giveRest = useGiveRest();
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

  const resubmit = (list: FullNote[], left: ReturnType<typeof leftHere>) => {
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

    for (const id of left.drafts) {
      const draft = readNoteDraft(id);
      if (!draft) continue;
      const note = list.find((n) => n.id === id);
      // Written in since it was refused: it is made with all of it, below.
      if (!note && left.toMake.has(id)) continue;
      if (!note || note.trashedAt) {
        if (pagesOf(draft).every(isLeft)) removeNoteDraft(id);
        continue;
      }
      const serverAt = Date.parse(note.updatedAt);

      const patch: PatchNoteContent = {};
      const base: ContentBase = {};
      const baseText: ContentBaseText = {};
      for (const field of CONTENT_FIELDS) {
        const entry = draft.fields[field];
        if (!entry || !isLeft(entry.page)) continue;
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

      if (draft.items && isLeft(draft.items.page)) {
        const { rows, at, refused = [] } = draft.items;
        // When the server's copy is the newer one, only what it refused is news to it.
        const owed = at > serverAt ? rows : rows.filter((row) => refused.includes(rowId(row)));
        if (owed.length === 0 || note.type !== 'list') {
          clearDraftItems(id);
        } else if (!left.queuedItems.has(id)) {
          for (const itemId of refused) unmarkRefusedRow(id, itemId);
          if (resendRows(queryClient, note, owed)) restoring = true;
          else clearDraftItems(id);
        }
      }
    }

    for (const id of left.unmade) {
      const unmade = readUnmade(id);
      // One in an open composer, here or in another tab, has more words to come.
      if (!unmade || !isLeft(unmade.openIn)) continue;
      const note = list.find((n) => n.id === id);
      // Thrown away since, and not taken back, or deleted for good.
      if (note ? note.trashedAt && unmade.trashed !== false : !left.toMake.has(id)) {
        dropUnmade(id);
        continue;
      }
      // Where it had got there after all, or the outbox has just tried (it is on
      // its way, or it was refused again), what is left is to finish the job.
      if (!note && !createOf(queryClient, id)) {
        remakeNote(queryClient, unmade);
        restoring = true;
      }
      void noteReady(queryClient, id, { made: note !== undefined }).then(() => giveRest(id));
    }

    if (restoring) show({ message: t('restoringUnsaved') });
  };
  // Read through a ref: the effect below runs once per boot, with whatever the
  // mutation hooks are by then.
  const resubmitRef = useRef(resubmit);
  resubmitRef.current = resubmit;

  const takeovers = useTakeovers((s) => s.count);
  useEffect(() => {
    if (!isSuccess || !online || resubmitted >= takeovers) return;
    resubmitted = takeovers;
    const left = leftHere(queryClient);
    if (left.drafts.length === 0 && left.unmade.length === 0) return;
    // Compared against the server itself, not the cache: the cache now boots
    // from the local copy (DECISIONS #63), which already shows these edits and
    // would make every draft look delivered.
    void fetchServerNotes()
      .then(async (list) => {
        await takeOverLeft();
        resubmitRef.current(list, left);
      })
      .catch(() => {
        // Unreachable after all: try again on the next boot.
        resubmitted = -1;
      });
  }, [isSuccess, online, takeovers, queryClient]);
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

/** Has this page speak for those that wrote what was left here, but for the ones still open. */
async function takeOverLeft(): Promise<void> {
  const pages = new Set([
    ...listNoteDraftIds().flatMap((id) => pagesOf(readNoteDraft(id))),
    ...listUnmadeIds().map((id) => readUnmade(id)?.openIn),
  ]);
  await Promise.all([...pages].map((page) => page && takeOver(page)));
}

/** The corpus as the server has it, with nothing local laid over it. */
const fetchServerNotes = () => api<FullNote[]>('/api/notes');
