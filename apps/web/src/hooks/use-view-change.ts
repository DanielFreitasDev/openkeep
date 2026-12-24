import { useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { clearBoardHistory } from '../stores/board-history.js';
import { useSelectionStore } from '../stores/selection.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUiStore } from '../stores/ui.js';

/**
 * Another view, by the drawer, a label or the search box: nothing is selected
 * in it, and what was done in the last one can no longer be undone there, so
 * the snackbar that offers it goes too (Keep's script, 2026-12-22).
 */
export function useViewChange(): void {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    clearBoardHistory();
    useSnackbarStore.getState().clearPassing();
    useSelectionStore.getState().clear();
    useUiStore.getState().setFocusedNoteId(null);
  }, [pathname]);
}
