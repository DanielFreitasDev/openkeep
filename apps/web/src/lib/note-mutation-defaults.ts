import type {
  ContentBase,
  ContentBaseText,
  ContentField,
  CreateNote,
  FullNote,
  NoteContentResult,
  PatchNoteContent,
  PatchNoteState,
} from '@openkeep/shared';
import { contentHash, positionBefore } from '@openkeep/shared';
import {
  type Mutation,
  MutationObserver,
  onlineManager,
  type QueryClient,
} from '@tanstack/react-query';
import i18n from '../i18n/index.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { ApiError } from './api.js';
import {
  clearAckedDraftFields,
  clearComposerDraftIfNote,
  dropDraftFields,
  removeNoteDraft,
} from './drafts.js';
import { addLabelToNoteApi, removeLabelFromNoteApi } from './labels-api.js';
import { mergeNote, removeNote, upsertNote } from './note-selectors.js';
import * as apiNotes from './notes-api.js';
import { notesQuery } from './notes-api.js';
import { registerNotesOverlay } from './notes-overlay.js';

/**
 * The offline outbox. Every write below carries a mutationKey and registers
 * its full lifecycle here, so a mutation paused while offline (or cut off by a
 * closed tab) is persisted to the account's IndexedDB database and resumed
 * after a reload — components hold only the key (useMutation({ mutationKey })),
 * never the implementation. `local-persist.ts` lists the same keys.
 */
export const noteMutationKeys = {
  create: ['notes', 'create'] as const,
  patchContent: ['notes', 'patchContent'] as const,
  patchState: ['notes', 'patchState'] as const,
  trash: ['notes', 'trash'] as const,
  restore: ['notes', 'restore'] as const,
  deleteForever: ['notes', 'deleteForever'] as const,
  emptyTrash: ['notes', 'emptyTrash'] as const,
  setNoteLabel: ['labels', 'setNoteLabel'] as const,
};

export interface ContentVars {
  id: string;
  patch: PatchNoteContent;
  /**
   * Set when the write was made offline: the server version each field was
   * edited on (DECISIONS #63). Written onto the variables by `onMutate`, so it
   * is persisted with the outbox and survives a reload.
   */
  base?: ContentBase;
  /**
   * The text each `base` hash names, so the server can merge the edit into a
   * note that moved meanwhile, as Keep does (DECISIONS #75). Captured and
   * inherited together with `base`.
   */
  baseText?: ContentBaseText;
}

export interface NoteLabelVars {
  noteId: string;
  labelId: string;
  on: boolean;
}

const CONTENT_FIELDS: readonly ContentField[] = ['title', 'bodyHtml'];

/**
 * One note, one queue: writes to the same note leave in the order they were
 * made.
 *
 * React Query resumes paused mutations concurrently, so an outbox drained on
 * reconnect used to put three PATCHes for one note on the wire at once and let
 * the server apply whichever arrived last — "last writer wins" quietly became
 * "last arriver wins", and the order of arrival is not the order somebody
 * typed. That is how an offline edit could end up overwritten by an earlier
 * value of the same field. Chaining by note id costs nothing at this volume
 * (saves are debounced) and leaves writes to *other* notes untouched, so a
 * slow request never holds up a different card. Queued media uploads ride the
 * same chain, so a picture never reaches a note before the note does.
 *
 * A failed link must not stall the queue behind it, hence `then(run, run)`;
 * the caller still gets the real rejection so `onError` fires as before.
 */
const noteWriteChain = new Map<string, Promise<unknown>>();

export function inOrder<T>(noteId: string, run: () => Promise<T>): Promise<T> {
  const previous = noteWriteChain.get(noteId) ?? Promise.resolve();
  const result = previous.then(run, run);
  const settled = result.then(
    () => undefined,
    () => undefined,
  );
  noteWriteChain.set(noteId, settled);
  void settled.then(() => {
    // Only the tail clears the entry, or a slower predecessor would drop a
    // queue that is still being written to.
    if (noteWriteChain.get(noteId) === settled) noteWriteChain.delete(noteId);
  });
  return result;
}

/**
 * Resolves once the writes already made to this note have reached the server
 * (or failed) — what a server-side read of the note (Copy to Google Docs, an AI
 * summary or title) waits for, so it works on what the person just typed rather
 * than the save before it. A macrotask first: React Query starts a mutation's
 * function a few microtasks after `mutate`, and the chain only knows it from
 * then on.
 */
export async function noteWritesSettled(noteId: string): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await (noteWriteChain.get(noteId) ?? Promise.resolve());
}

const sameKey = (m: Mutation<unknown, Error, unknown, unknown>, key: readonly string[]) =>
  m.options.mutationKey?.join('/') === key.join('/');

/** Content writes to `id` still pending, oldest first. */
function pendingContent(qc: QueryClient, id: string) {
  return qc
    .getMutationCache()
    .getAll()
    .filter(
      (m) =>
        m.state.status === 'pending' &&
        sameKey(m, noteMutationKeys.patchContent) &&
        (m.state.variables as ContentVars | undefined)?.id === id,
    ) as Mutation<NoteContentResult, Error, ContentVars, unknown>[];
}

/** The pending content writes made after `vars` (found by identity). */
function laterContent(qc: QueryClient, vars: ContentVars) {
  const all = pendingContent(qc, vars.id);
  const index = all.findIndex((m) => m.state.variables === vars);
  return index === -1 ? [] : all.slice(index + 1);
}

/**
 * The base of an offline content write: for each field, the server version
 * the device was looking at. An earlier offline write to the same field
 * already knows it (everything typed since was typed on top of it); otherwise
 * it is the value the cache holds right now, before this write is applied —
 * the server's, or the value of an online write still in flight that will be
 * the server's by the time this one leaves (the chain keeps them in order).
 */
export function captureBase(
  qc: QueryClient,
  vars: ContentVars,
  { inheritOnly = false }: { inheritOnly?: boolean } = {},
): ContentBase {
  return captureBaseWithText(qc, vars, { inheritOnly }).base;
}

/** `captureBase`, plus the text each hash was taken from (DECISIONS #75). */
export function captureBaseWithText(
  qc: QueryClient,
  vars: ContentVars,
  { inheritOnly = false }: { inheritOnly?: boolean } = {},
): { base: ContentBase; baseText: ContentBaseText } {
  const note = qc.getQueryData(notesQuery.queryKey)?.find((n) => n.id === vars.id);
  const createQueued = qc
    .getMutationCache()
    .getAll()
    .some(
      (m) =>
        m.state.status === 'pending' &&
        sameKey(m, noteMutationKeys.create) &&
        (m.state.variables as { id?: string } | undefined)?.id === vars.id,
    );
  // A note nobody else has seen yet cannot conflict.
  if (!note || createQueued) return { base: {}, baseText: {} };
  const earlier = pendingContent(qc, vars.id)
    .map((m) => m.state.variables)
    .filter((v): v is ContentVars => v?.base !== undefined);
  const base: ContentBase = {};
  const baseText: ContentBaseText = {};
  for (const field of CONTENT_FIELDS) {
    if (vars.patch[field] === undefined) continue;
    const from = earlier.find((v) => v.base?.[field] !== undefined);
    const inherited = from?.base?.[field];
    if (inherited !== undefined) {
      base[field] = inherited;
      const text = from?.baseText?.[field];
      if (text !== undefined) baseText[field] = text;
    } else if (!inheritOnly) {
      base[field] = contentHash(note[field]);
      baseText[field] = note[field];
    }
  }
  return { base, baseText };
}

/**
 * Only the last offline write of each field is worth sending: the ones before
 * it are keystrokes the server never needs to see, and sending them would turn
 * one conflict into one version per autosave. A superseded field is dropped
 * here and its base handed to the write that supersedes it, so the check is
 * made once, on the final text — even when that write was made after the
 * connection came back.
 */
function coalesce(qc: QueryClient, vars: ContentVars): PatchNoteContent {
  if (!vars.base) return vars.patch;
  const later = laterContent(qc, vars);
  const send: PatchNoteContent = {};
  for (const field of CONTENT_FIELDS) {
    const value = vars.patch[field];
    if (value === undefined) continue;
    const successor = later.find((m) => m.state.variables?.patch[field] !== undefined);
    if (!successor) {
      send[field] = value;
      continue;
    }
    const next = successor.state.variables;
    const base = vars.base[field];
    if (next && base !== undefined && next.base?.[field] === undefined) {
      next.base = { ...next.base, [field]: base };
      const text = vars.baseText?.[field];
      if (text !== undefined) next.baseText = { ...next.baseText, [field]: text };
    }
  }
  return send;
}

// ------------------------------------------------- optimistic appliers

/**
 * What each queued write does to the corpus. Used twice: when the write is
 * made, and over every corpus the server sends while it is still queued (the
 * notes overlay), so a refetch never shows the note as if the write had not
 * happened.
 */
function optimisticNote(list: FullNote[] | undefined, input: CreateNote & { id: string }) {
  const minPos = list
    ?.map((n) => n.position)
    .sort()
    .at(0);
  const now = new Date().toISOString();
  const note: FullNote = {
    id: input.id,
    type: input.type ?? 'text',
    title: input.title ?? '',
    bodyHtml: input.bodyHtml ?? '',
    hasLinks: false,
    items: [],
    labelIds: [],
    attachments: [],
    reminder: null,
    collaborators: [],
    role: 'owner',
    pinned: input.pinned ?? false,
    archived: false,
    isTemplate: false,
    locked: false,
    color: input.color ?? 'default',
    background: input.background ?? 'none',
    position: positionBefore(minPos ?? null),
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return note;
}

const contentOf = (patch: PatchNoteContent): Partial<FullNote> => {
  const out: Partial<FullNote> = {};
  if (patch.title !== undefined) out.title = patch.title;
  if (patch.bodyHtml !== undefined) out.bodyHtml = patch.bodyHtml;
  return out;
};

const appliers: Record<string, (list: FullNote[], vars: unknown) => FullNote[]> = {
  'notes/create': (list, vars) => {
    const input = vars as CreateNote & { id: string };
    return list.some((n) => n.id === input.id)
      ? list
      : upsertNote(list, optimisticNote(list, input));
  },
  'notes/patchContent': (list, vars) => {
    const { id, patch } = vars as ContentVars;
    return mergeNote(list, id, contentOf(patch));
  },
  'notes/patchState': (list, vars) => {
    const { id, patch } = vars as { id: string; patch: PatchNoteState };
    return mergeNote(list, id, patch);
  },
  'notes/trash': (list, vars) => {
    const note = list.find((n) => n.id === vars);
    if (!note || note.trashedAt) return list;
    return mergeNote(list, vars as string, { trashedAt: new Date().toISOString(), pinned: false });
  },
  'notes/restore': (list, vars) => {
    const note = list.find((n) => n.id === vars);
    if (!note?.trashedAt) return list;
    return mergeNote(list, vars as string, { trashedAt: null });
  },
  'notes/deleteForever': (list, vars) => removeNote(list, vars as string),
  'notes/emptyTrash': (list) => list.filter((n) => n.trashedAt === null),
  'labels/setNoteLabel': (list, vars) => {
    const { noteId, labelId, on } = vars as NoteLabelVars;
    const note = list.find((n) => n.id === noteId);
    if (!note || note.labelIds.includes(labelId) === on) return list;
    const labelIds = on ? [...note.labelIds, labelId] : note.labelIds.filter((x) => x !== labelId);
    return mergeNote(list, noteId, { labelIds });
  },
};

/** Replay every queued write over a corpus fresh from the server. */
export function overlayPendingWrites(list: FullNote[], qc: QueryClient): FullNote[] {
  let next = list;
  for (const m of qc.getMutationCache().getAll()) {
    if (m.state.status !== 'pending') continue;
    const apply = appliers[m.options.mutationKey?.join('/') ?? ''];
    if (apply) next = apply(next, m.state.variables);
  }
  return next;
}

/** Re-fires a keyed mutation (defaults supply the lifecycle); errors re-toast. */
function refire(queryClient: QueryClient, mutationKey: readonly string[], variables: unknown) {
  const observer = new MutationObserver<unknown, Error, unknown>(queryClient, {
    mutationKey: [...mutationKey],
  });
  void observer.mutate(variables).catch(() => undefined);
}

export function registerNoteMutationDefaults(queryClient: QueryClient) {
  registerNotesOverlay(overlayPendingWrites);

  const setNotes = (updater: (list: FullNote[] | undefined) => FullNote[]) =>
    queryClient.setQueryData(notesQuery.queryKey, updater);
  const apply = (key: readonly string[], vars: unknown) =>
    setNotes((old) => appliers[key.join('/')]!(old ?? [], vars));

  const saveFailedToast = (retry: () => void) =>
    useSnackbarStore.getState().show({
      message: i18n.t('common:saveFailed'),
      actionLabel: i18n.t('common:retry'),
      onAction: retry,
    });

  /**
   * A server reply that says the write is already done — a replay of a delete
   * that landed before the tab closed — is not a failure.
   */
  const alreadyDone = (err: unknown, statuses: number[]) =>
    err instanceof ApiError && statuses.includes(err.status);

  queryClient.setMutationDefaults(noteMutationKeys.create, {
    mutationFn: async (input: CreateNote & { id: string }): Promise<FullNote> => {
      try {
        return await inOrder(input.id, () => apiNotes.createNote(input));
      } catch (err) {
        // Replay of a create that already landed (client-generated id):
        // treat the 409 as delivered and converge on the server copy.
        if (err instanceof ApiError && err.status === 409 && err.code === 'conflict') {
          const existing = queryClient
            .getQueryData(notesQuery.queryKey)
            ?.find((n) => n.id === input.id);
          if (existing) return existing;
          void queryClient.invalidateQueries({ queryKey: notesQuery.queryKey });
        }
        throw err;
      }
    },
    onMutate: (input: CreateNote & { id: string }) => apply(noteMutationKeys.create, input),
    onSuccess: (note) => {
      // Media added while the create was queued is already on the cached note.
      setNotes((old) => {
        const cached = old?.find((n) => n.id === note.id);
        const local = cached?.attachments.filter(
          (a) => !note.attachments.some((b) => b.id === a.id),
        );
        return upsertNote(
          old,
          local?.length ? { ...note, attachments: [...note.attachments, ...local] } : note,
        );
      });
      clearComposerDraftIfNote(note.id);
    },
    onError: (_e, input) => {
      setNotes((old) => removeNote(old, input.id));
      saveFailedToast(() => refire(queryClient, noteMutationKeys.create, input));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.patchContent, {
    mutationFn: (vars: ContentVars) =>
      inOrder(vars.id, async (): Promise<NoteContentResult> => {
        const send = coalesce(queryClient, vars);
        if (Object.keys(send).length === 0) {
          // Everything here is superseded by a later queued write: nothing to
          // send, and the cache already shows the newer text.
          const n = queryClient.getQueryData(notesQuery.queryKey)?.find((x) => x.id === vars.id);
          return {
            id: vars.id,
            title: n?.title ?? '',
            bodyHtml: n?.bodyHtml ?? '',
            hasLinks: n?.hasLinks ?? false,
            hiddenLinks: n?.hiddenLinks ?? [],
            updatedAt: n?.updatedAt ?? new Date().toISOString(),
          };
        }
        const fields = CONTENT_FIELDS.filter(
          (f) => send[f] !== undefined && vars.base?.[f] !== undefined,
        );
        const base = Object.fromEntries(fields.map((f) => [f, vars.base?.[f]]));
        const baseText = Object.fromEntries(
          fields
            .filter((f) => vars.baseText?.[f] !== undefined)
            .map((f) => [f, vars.baseText?.[f]]),
        );
        return apiNotes.patchNoteContent(
          vars.id,
          fields.length > 0
            ? { ...send, base, ...(Object.keys(baseText).length > 0 ? { baseText } : {}) }
            : send,
        );
      }),
    onMutate: (vars: ContentVars) => {
      // Made offline: remember which server version it was made on. Written
      // onto the variables themselves because they are what the outbox
      // persists and what the mutation function receives after a reload.
      // Made online on top of offline writes not yet sent (typing straight
      // after reconnecting): it inherits their base, so the check is made on
      // the final text whichever of them reaches the server first.
      if (!vars.base) {
        const { base, baseText } = captureBaseWithText(queryClient, vars, {
          inheritOnly: onlineManager.isOnline(),
        });
        if (Object.keys(base).length > 0) vars.base = base;
        if (Object.keys(baseText).length > 0) vars.baseText = baseText;
      }
      apply(noteMutationKeys.patchContent, vars);
      return { sentAt: Date.now() };
    },
    onSuccess: (result: NoteContentResult, vars: ContentVars, ctx) => {
      // A field a later queued write sets again stays as the user left it;
      // merging this ack would flash the older text in between.
      const later = new Set(
        laterContent(queryClient, vars).flatMap((m) =>
          CONTENT_FIELDS.filter((f) => m.state.variables?.patch[f] !== undefined),
        ),
      );
      const merge: Partial<FullNote> = { updatedAt: result.updatedAt };
      if (!later.has('title')) merge.title = result.title;
      if (!later.has('bodyHtml')) {
        merge.bodyHtml = result.bodyHtml;
        merge.hasLinks = result.hasLinks;
      }
      setNotes((old) => mergeNote(old, result.id, merge));
      // Resumed-after-reload mutations may lose their context; sentAt 0 keeps
      // the clear equality-only, which never over-clears.
      const sentAt = (ctx as { sentAt?: number } | undefined)?.sentAt ?? 0;
      clearAckedDraftFields(result.id, vars.patch, sentAt, {
        title: result.title,
        bodyHtml: result.bodyHtml,
      });
      // Merged with another device's edit (Keep's rule, DECISIONS #75): the
      // server's text above already holds this device's words, so the local
      // draft of those fields has nothing left to restore. No notice: Keep
      // shows none.
      const merged = result.merged ?? [];
      if (merged.length > 0) dropDraftFields(result.id, merged);
    },
    onError: (_e, vars: ContentVars) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.patchContent, vars));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.patchState, {
    mutationFn: ({ id, patch }: { id: string; patch: PatchNoteState }) =>
      inOrder(id, () => apiNotes.patchNoteState(id, patch)),
    onMutate: (vars: { id: string; patch: PatchNoteState }) =>
      apply(noteMutationKeys.patchState, vars),
    onSuccess: (result) => {
      const { id, ...state } = result;
      setNotes((old) => mergeNote(old, id, state));
    },
    onError: (_e, vars) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.patchState, vars));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.trash, {
    mutationFn: (id: string) => inOrder(id, () => apiNotes.trashNote(id)),
    onMutate: (id: string) => apply(noteMutationKeys.trash, id),
    onSuccess: (note: FullNote) => {
      setNotes((old) => upsertNote(old, note));
      removeNoteDraft(note.id);
    },
    onError: (_e, id: string) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.trash, id));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.restore, {
    mutationFn: (id: string) => inOrder(id, () => apiNotes.restoreNote(id)),
    onMutate: (id: string) => apply(noteMutationKeys.restore, id),
    onSuccess: (note: FullNote) => setNotes((old) => upsertNote(old, note)),
    onError: (_e, id: string) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.restore, id));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.deleteForever, {
    mutationFn: (id: string) =>
      inOrder(id, async () => {
        try {
          await apiNotes.deleteNoteForever(id);
        } catch (err) {
          // Gone already: the replay of a delete that landed before a reload.
          if (!alreadyDone(err, [404])) throw err;
        }
      }),
    onMutate: (id: string) => {
      apply(noteMutationKeys.deleteForever, id);
      removeNoteDraft(id);
    },
    onError: (_e, id: string) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.deleteForever, id));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.emptyTrash, {
    mutationFn: () => apiNotes.emptyTrash(),
    onMutate: () => apply(noteMutationKeys.emptyTrash, undefined),
    onError: () => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.emptyTrash, undefined));
    },
  });

  queryClient.setMutationDefaults(noteMutationKeys.setNoteLabel, {
    mutationFn: ({ noteId, labelId, on }: NoteLabelVars) =>
      inOrder(noteId, async () => {
        try {
          if (on) await addLabelToNoteApi(noteId, labelId);
          else await removeLabelFromNoteApi(noteId, labelId);
        } catch (err) {
          // Removing a label the note no longer has is the state asked for.
          if (on || !alreadyDone(err, [404])) throw err;
        }
      }),
    onMutate: (vars: NoteLabelVars) => apply(noteMutationKeys.setNoteLabel, vars),
    onError: (_e, vars: NoteLabelVars) => {
      saveFailedToast(() => refire(queryClient, noteMutationKeys.setNoteLabel, vars));
    },
  });
}
