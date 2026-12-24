import i18n from '../i18n/index.js';
import { BRIEFLY_MS, useSnackbarStore } from './snackbar.js';

/** Something done to notes on the board, and how to take it back and do it again. */
export interface BoardStep {
  undo: () => void;
  redo: () => void;
}

/** How far back Keep's goes. */
const STEPS_MAX = 100;

let done: BoardStep[] = [];
let undone: BoardStep[] = [];

const takeBack = (step: BoardStep) => {
  done = done.filter((s) => s !== step);
  step.undo();
  undone = [...undone, step];
};

/**
 * Keeps what was just done for Ctrl+Z (MATRIX BOARD-02; Keep's script,
 * 2026-12-22). With a message, a snackbar says it and offers Undo; once that
 * snackbar has gone the thing is settled, and Ctrl+Z goes past it.
 */
export function remember(step: BoardStep, message?: string) {
  done = [...done, step].slice(-STEPS_MAX);
  undone = [];
  if (message === undefined) return;
  useSnackbarStore.getState().show({
    message,
    actionLabel: i18n.t('common:undo'),
    onAction: () => takeBack(step),
    onGone: () => {
      done = done.filter((s) => s !== step);
    },
  });
}

/** Ctrl+Z and Ctrl+Y on the board. */
export function walkBoardHistory(dir: 'undo' | 'redo') {
  const step = (dir === 'undo' ? done : undone).at(-1);
  if (!step) return;
  if (dir === 'undo') takeBack(step);
  else {
    undone = undone.slice(0, -1);
    step.redo();
    done = [...done, step];
  }
  useSnackbarStore.getState().show({
    message: i18n.t(dir === 'undo' ? 'common:actionUndone' : 'common:actionRedone'),
    durationMs: BRIEFLY_MS,
  });
}

/** Another view, a note opened or closed, the composer opened or closed: it starts over. */
export function clearBoardHistory() {
  done = [];
  undone = [];
}
