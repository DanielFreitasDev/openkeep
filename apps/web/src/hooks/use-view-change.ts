import { useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { clearBoardHistory } from '../stores/board-history.js';
import { useSelectionStore } from '../stores/selection.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUiStore } from '../stores/ui.js';

let parting: string | null = null;
let renamed = { from: '', to: '' };

/** For whoever leaves a view and has to say why: the change itself clears the snackbars. */
export function sayAfterViewChange(message: string): void {
  parting = message;
}

/** For a view whose address changes under it, because its label has another name. */
export function viewRenamed(from: string, to: string): void {
  renamed = { from, to };
}

/** Whether going from one path to the other leaves the page in the view it was. */
export const isSameView = (from: string, to: string): boolean =>
  from === to || (from === renamed.from && to === renamed.to);

/**
 * Another view, by the drawer, a label or the search box: nothing is selected
 * in it, and what was done in the last one can no longer be undone there, so
 * the snackbar that offers it goes too (Keep's script, 2026-12-22).
 */
export function useViewChange(): void {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const shown = useRef(pathname);
  useEffect(() => {
    const same = isSameView(shown.current, pathname);
    shown.current = pathname;
    if (same) return;
    clearBoardHistory();
    useSnackbarStore.getState().clearPassing();
    useSelectionStore.getState().clear();
    useUiStore.getState().setFocusedNoteId(null);
    if (parting !== null) useSnackbarStore.getState().show({ message: parting });
    parting = null;
  }, [pathname]);
}
