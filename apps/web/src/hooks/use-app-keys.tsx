import type { FullNote } from '@openkeep/shared';
import { comparePositions, positionBetween } from '@openkeep/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FEEDBACK_URL } from '../lib/links.js';
import { focusNoteCard } from '../lib/note-focus.js';
import { notesQuery } from '../lib/notes-api.js';
import { announce } from '../stores/announcer.js';
import { walkBoardHistory } from '../stores/board-history.js';
import { useSelectionStore } from '../stores/selection.js';
import { useUiStore } from '../stores/ui.js';
import { useBoardActions } from './use-board-actions.js';
import { useExtras } from './use-extras.js';
import { useKeyScope } from './use-key-scope.js';
import { useNoteMutations } from './use-note-mutations.js';
import { useOfflineLocked } from './use-online.js';
import { useToggleView } from './use-toggle-view.js';

/**
 * Base + grid keyboard scopes (Keep's map, from the shared registry).
 * Handlers read stores imperatively so the bindings stay STABLE — rapid key
 * sequences never hit stale closures.
 */
export function useAppKeys() {
  const { t } = useTranslation('notes');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { patchState } = useNoteMutations();
  const move = patchState.mutate;
  const board = useBoardActions();
  const toggleView = useToggleView();
  const extras = useExtras();
  const offlineLocked = useOfflineLocked();

  const bindings = useMemo(() => {
    const notesNow = () => queryClient.getQueryData(notesQuery.queryKey) ?? [];
    const focusedNow = () => {
      const id = useUiStore.getState().focusedNoteId;
      return id ? notesNow().find((n) => n.id === id) : undefined;
    };
    /** What a key acts on: the selected notes, or else the one with the focus (Keep). */
    const targets = (): FullNote[] => {
      const { selected } = useSelectionStore.getState();
      if (selected.size === 0) return [focusedNow() ?? []].flat();
      const byId = new Map(notesNow().map((n) => [n.id, n]));
      return [...selected].flatMap((id) => byId.get(id) ?? []);
    };

    const moveFocus = (delta: number) => {
      const { viewNoteIds, focusedNoteId, setFocusedNoteId } = useUiStore.getState();
      if (viewNoteIds.length === 0) return;
      const idx = focusedNoteId ? viewNoteIds.indexOf(focusedNoteId) : -1;
      const next = idx === -1 ? (delta > 0 ? 0 : viewNoteIds.length - 1) : idx + delta;
      const clamped = Math.max(0, Math.min(viewNoteIds.length - 1, next));
      const id = viewNoteIds[clamped];
      if (!id) return;
      setFocusedNoteId(id);
      focusNoteCard(id);
    };

    /** Past the next note on the screen, within its own section. */
    const reorderFocused = (delta: 1 | -1) => {
      const focused = focusedNow();
      if (!focused || focused.trashedAt) return;
      const { viewNoteIds } = useUiStore.getState();
      const index = viewNoteIds.indexOf(focused.id) + delta;
      const section = notesNow()
        .filter(
          (n) =>
            n.id !== focused.id &&
            !n.trashedAt &&
            n.archived === focused.archived &&
            n.pinned === focused.pinned,
        )
        .sort(comparePositions);
      const past = section.findIndex((n) => n.id === viewNoteIds[index]);
      if (past === -1) return;
      const at = delta > 0 ? past + 1 : past;
      const position = positionBetween(
        section[at - 1]?.position ?? null,
        section[at]?.position ?? null,
      );
      move({ id: focused.id, patch: { position } });
      announce(t('noteMoved', { index }));
    };

    const compose = (detail: 'text' | 'list') => {
      if (useSelectionStore.getState().selected.size > 0) return;
      document.dispatchEvent(new CustomEvent('openkeep:compose', { detail }));
    };

    const base: Record<string, () => void> = {
      c: () => compose('text'),
      l: () => compose('list'),
      '/': () => {
        void navigate({ to: '/search', search: (old: Record<string, unknown>) => old }).then(() =>
          (document.querySelector('header input[type="text"]') as HTMLInputElement | null)?.focus(),
        );
      },
      '?': () => useUiStore.getState().setActiveDialog('shortcuts'),
      'mod+/': () => useUiStore.getState().setActiveDialog('shortcuts'),
      // Keep's @: send feedback, as the gear menu's item does.
      '@': () => window.open(FEEDBACK_URL, '_blank', 'noreferrer'),
      'mod+g': toggleView,
    };

    const open = () => {
      const focused = focusedNow();
      if (!focused) return;
      void navigate({
        to: '.',
        search: (old: Record<string, unknown>) => ({ ...old, note: focused.id }),
        resetScroll: false,
      });
    };

    /** Keep's `e` only ever archives; the extras' puts notes back that all are archived. */
    const archive = () => {
      const notes = targets();
      if (extras && notes.every((n) => n.archived)) board.unarchive(notes);
      else board.archive(notes);
    };

    // Everything here changes notes: Keep does none of it without a connection.
    const changes: Record<string, () => void> = {
      'shift+j': () => reorderFocused(1),
      'shift+k': () => reorderFocused(-1),
      e: archive,
      f: () => board.togglePin(targets()),
      '#': () => board.remove(targets()),
      delete: () => board.remove(targets()),
      'mod+z': () => walkBoardHistory('undo'),
      'mod+y': () => walkBoardHistory('redo'),
      'mod+shift+z': () => walkBoardHistory('redo'),
    };
    if (extras) {
      // An OpenKeep extra: Keep has Delete alone.
      changes.backspace = () => {
        if (useSelectionStore.getState().selected.size > 0) board.remove(targets());
      };
    }

    const grid: Record<string, () => void> = {
      j: () => moveFocus(1),
      k: () => moveFocus(-1),
      enter: open,
      o: open,
      x: () => {
        const focused = focusedNow();
        if (focused) useSelectionStore.getState().toggle(focused.id);
      },
      'mod+a': () => useSelectionStore.getState().selectMany(useUiStore.getState().viewNoteIds),
      escape: () => {
        const selection = useSelectionStore.getState();
        if (selection.selected.size > 0) selection.clear();
        else useUiStore.getState().setFocusedNoteId(null);
      },
      ...(offlineLocked ? {} : changes),
    };

    return { base, grid };
  }, [navigate, queryClient, move, board, toggleView, extras, offlineLocked, t]);

  useKeyScope('base', bindings.base);
  useKeyScope('grid', bindings.grid);

  // The note with the focus has left the view (archived, deleted): the one
  // before it takes the focus, or the one after when it was the first (Keep).
  const focusedNoteId = useUiStore((s) => s.focusedNoteId);
  const viewNoteIds = useUiStore((s) => s.viewNoteIds);
  const setFocusedNoteId = useUiStore((s) => s.setFocusedNoteId);
  const shown = useRef(viewNoteIds);
  useEffect(() => {
    const before = shown.current;
    shown.current = viewNoteIds;
    if (!focusedNoteId || viewNoteIds.includes(focusedNoteId)) return;
    const at = before.indexOf(focusedNoteId);
    const next = [...before.slice(0, Math.max(at, 0)).reverse(), ...before.slice(at + 1)].find(
      (id) => viewNoteIds.includes(id),
    );
    setFocusedNoteId(next ?? null);
    // The focus went with the card.
    if (next && document.activeElement === document.body) focusNoteCard(next);
  }, [focusedNoteId, viewNoteIds, setFocusedNoteId]);
}

/** Views call this to publish their visible order for j/k + Ctrl+A. */
export function usePublishViewOrder(ids: string[]) {
  const setViewNoteIds = useUiStore((s) => s.setViewNoteIds);
  useEffect(() => {
    setViewNoteIds(ids);
  }, [ids, setViewNoteIds]);
}
