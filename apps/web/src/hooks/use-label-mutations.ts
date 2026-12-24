import type { Label, PatchLabel } from '@openkeep/shared';
import {
  flattenLabelTree,
  labelSubtreeIds,
  positionBetween,
  sortLabels,
  splitLabelPath,
} from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../lib/api.js';
import {
  createLabelApi,
  deleteLabelApi,
  labelsQuery,
  mergedLabels,
  mergeLabelsApi,
  patchLabelApi,
} from '../lib/labels-api.js';
import { type NoteLabelVars, noteMutationKeys } from '../lib/note-mutation-defaults.js';
import { notesQuery } from '../lib/notes-api.js';
import { applyLabelMerge } from '../lib/realtime-apply.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useBoardActions } from './use-board-actions.js';

const REFUSED: Record<string, string> = {
  label_limit_reached: 'limitReached',
  label_exists: 'labelExists',
};

export function useLabelMutations() {
  const { t } = useTranslation('labels');
  const queryClient = useQueryClient();
  const show = useSnackbarStore((s) => s.show);

  const setLabels = (updater: (l: Label[] | undefined) => Label[]) =>
    queryClient.setQueryData(labelsQuery.queryKey, updater);

  const onLabelError = (err: unknown) => {
    const why = err instanceof ApiError && REFUSED[err.code];
    if (why) show({ message: t(why) });
    void queryClient.invalidateQueries({ queryKey: labelsQuery.queryKey });
  };

  /** The server's order: depth-first, sibling position first, name as tiebreak. */
  const ordered = (l: Label[]) => flattenLabelTree(l).map((f) => f.label);

  const create = useMutation({
    // One at a time, in the order typed: a new label lands after the last one
    // the server has, so two creates racing each other could commit in either
    // order and "Zebra, Apple" typed fast came back as "Apple, Zebra".
    scope: { id: 'label-create' },
    mutationFn: ({ name, parentId }: { name: string; parentId?: string | null }) =>
      createLabelApi(name, parentId ?? null),
    onSuccess: (label) => setLabels((old) => ordered([...(old ?? []), label])),
    onError: onLabelError,
  });

  /** Rename / colour / emoji / parent / position — one optimistic PATCH. */
  const patch = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PatchLabel }) => patchLabelApi(id, patch),
    onMutate: ({ id, patch }) =>
      setLabels((old) => ordered((old ?? []).map((l) => (l.id === id ? { ...l, ...patch } : l)))),
    onError: onLabelError,
  });

  const rename = {
    mutate: ({ id, name }: { id: string; name: string }) => patch.mutate({ id, patch: { name } }),
  };

  const current = () => queryClient.getQueryData(labelsQuery.queryKey) ?? [];

  /**
   * The label at a typed path, made with whatever it is missing: "Work/Ideas"
   * makes Ideas under Work, and Work first when there is none. Anything else
   * would leave the separator meaning one thing in the URL and another where a
   * name is typed. Null when the server takes no more (it has been said why).
   */
  const createPath = async (path: string): Promise<Label | null> => {
    let label: Label | null = null;
    let parentId: string | null = null;
    for (const name of splitLabelPath(path)) {
      const known = current().find(
        (l) => l.parentId === parentId && l.name.toLowerCase() === name.toLowerCase(),
      );
      label = known ?? (await create.mutateAsync({ name, parentId }).catch(() => null));
      if (!label) return null;
      parentId = label.id;
    }
    return label;
  };

  /**
   * The one primitive behind every rearrangement: put `id` at `toIndex` of
   * `parentId`'s children. Reparenting and reordering are the same gesture in
   * a tree — one drag sets both — so they travel as a single PATCH and a move
   * is never briefly half-applied.
   *
   * `toIndex` counts in the destination list *without* the moved row, and only
   * that row is written: its position comes from the neighbours it lands
   * between (DECISIONS #12).
   */
  const move = (id: string, parentId: string | null, toIndex: number) => {
    const all = current();
    const me = all.find((l) => l.id === id);
    if (!me) return;
    // A cycle is a 400 from the server; catching it here keeps the optimistic
    // update from briefly drawing a tree that cannot exist.
    if (parentId !== null && labelSubtreeIds(all, id).includes(parentId)) return;

    const without = sortLabels(all.filter((l) => l.parentId === parentId && l.id !== id));
    const clamped = Math.max(0, Math.min(without.length, toIndex));
    const prev = without[clamped - 1]?.position ?? null;
    const next = without[clamped]?.position ?? null;
    // Already in that gap under that parent: a drop that moved nothing writes
    // nothing.
    const settled =
      me.parentId === parentId &&
      (prev === null || me.position > prev) &&
      (next === null || me.position < next);
    if (settled) return;

    const position = positionBetween(prev, next);
    patch.mutate({
      id,
      patch: me.parentId === parentId ? { position } : { parentId, position },
    });
  };

  /** Move within the current sibling group. */
  const reorder = (id: string, toIndex: number) => {
    const me = current().find((l) => l.id === id);
    if (me) move(id, me.parentId, toIndex);
  };

  /** Re-home a label (and its subtree); it lands last among its new siblings. */
  const setParent = (id: string, parentId: string | null) =>
    move(id, parentId, Number.MAX_SAFE_INTEGER);

  const remove = useMutation({
    mutationFn: (id: string) => deleteLabelApi(id),
    onMutate: (id) => {
      // Deleting a folder takes its contents: the server cascades the subtree,
      // so the cache has to drop the same set, not just the row clicked.
      const gone = new Set(labelSubtreeIds(current(), id));
      setLabels((old) => (old ?? []).filter((l) => !gone.has(l.id)));
      queryClient.setQueryData(notesQuery.queryKey, (old) =>
        old?.map((n) =>
          n.labelIds.some((x) => gone.has(x))
            ? { ...n, labelIds: n.labelIds.filter((x) => !gone.has(x)) }
            : n,
        ),
      );
    },
  });

  /** One label becomes another, here at once and with its sub-labels when the server answers. */
  const merge = useMutation({
    mutationFn: ({ from, into }: { from: string; into: string }) => mergeLabelsApi(from, into),
    onMutate: ({ from, into }) => {
      const labels = current();
      if (labels.some((l) => l.parentId === from)) return;
      applyLabelMerge(queryClient, {
        merged: [{ from, into }],
        labels: labels.filter((l) => l.id !== from),
      });
    },
    onSuccess: (answer) => applyLabelMerge(queryClient, answer),
    onError: (err, { from }) => {
      mergedLabels.delete(from);
      onLabelError(err);
      void queryClient.invalidateQueries({ queryKey: notesQuery.queryKey });
    },
  });

  // An outbox write (note-mutation-defaults): labelling offline is kept and
  // replayed like pinning or archiving — per-user state, last writer wins.
  const setNoteLabel = useMutation<void, Error, NoteLabelVars>({
    mutationKey: noteMutationKeys.setNoteLabel,
  });

  return {
    create,
    createPath,
    patch,
    rename,
    merge,
    move,
    reorder,
    setParent,
    remove,
    setNoteLabel,
  };
}

/** The labels of one note: puts one on or takes it off, and makes the one at a typed path. */
export function useNoteLabels(noteId: string) {
  const { createPath } = useLabelMutations();
  const board = useBoardActions();
  const put = (labelId: string, on: boolean) => board.label([noteId], labelId, on);
  const create = (path: string) =>
    void createPath(path).then((label) => label && put(label.id, true));
  return { put, create };
}
