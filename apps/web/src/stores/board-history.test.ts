import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n/index.js';
import { type BoardStep, clearBoardHistory, remember, walkBoardHistory } from './board-history.js';
import { useSnackbarStore } from './snackbar.js';

/** What is done to the board: each step adds its letter, and undoing it takes the letter off. */
let board: string;
const step = (letter: string): BoardStep => {
  const redo = () => {
    board += letter;
  };
  redo();
  return { redo, undo: () => (board = board.replace(letter, '')) };
};
const shown = () => useSnackbarStore.getState().current?.message;

describe('the history of the board', () => {
  beforeAll(() => initI18n('en'));
  beforeEach(() => {
    board = '';
    clearBoardHistory();
    useSnackbarStore.setState({ current: null });
  });

  it('takes steps back and does them again, and says so', () => {
    remember(step('a'));
    remember(step('b'));
    walkBoardHistory('undo');
    expect([board, shown()]).toEqual(['a', 'Action undone']);
    walkBoardHistory('undo');
    walkBoardHistory('redo');
    expect([board, shown()]).toEqual(['a', 'Action redone']);
    walkBoardHistory('redo');
    expect(board).toBe('ab');
  });

  it('does nothing past either end', () => {
    walkBoardHistory('undo');
    walkBoardHistory('redo');
    expect(shown()).toBeUndefined();
  });

  it('takes the same step back from the snackbar, once', () => {
    remember(step('a'));
    remember(step('b'), 'Note archived');
    useSnackbarStore.getState().act();
    expect(board).toBe('a');
    walkBoardHistory('redo');
    expect(board).toBe('ab');
  });

  it('goes past what is settled: its snackbar has gone', () => {
    remember(step('a'));
    remember(step('b'), 'Note archived');
    useSnackbarStore.getState().dismiss();
    walkBoardHistory('undo');
    expect(board).toBe('b');
  });

  it('settles a step when the next one takes over the snackbar', () => {
    remember(step('a'), 'Note archived');
    remember(step('b'), 'Note trashed');
    walkBoardHistory('undo');
    walkBoardHistory('undo');
    expect(board).toBe('a');
  });

  it('has nothing to do again after something new', () => {
    remember(step('a'));
    walkBoardHistory('undo');
    remember(step('b'));
    walkBoardHistory('redo');
    expect(board).toBe('b');
  });

  it('goes a hundred steps back', () => {
    for (let i = 0; i < 102; i++) remember(step('x'));
    for (let i = 0; i < 110; i++) walkBoardHistory('undo');
    expect(board).toBe('xx');
  });

  it('starts over in another view', () => {
    remember(step('a'));
    clearBoardHistory();
    walkBoardHistory('undo');
    expect(board).toBe('a');
  });
});
