import { describe, expect, it } from 'vitest';
import { noteKey } from './note-keys.js';

/** 'Ctrl+Shift+8' → the key press it stands for. */
const press = (combo: string, code = '') => {
  const parts = combo.split('+');
  const has = (name: string) => parts.includes(name);
  return noteKey({
    key: parts.at(-1) ?? '',
    code,
    ctrlKey: has('Ctrl'),
    metaKey: has('Meta'),
    altKey: has('Alt'),
    shiftKey: has('Shift'),
  });
};

describe('noteKey', () => {
  it('reads Keep’s editor keys', () => {
    expect(['Escape', 'Ctrl+Enter'].map((k) => press(k))).toEqual(['close', 'close']);
    expect([press('Ctrl+Shift+8'), press('Ctrl+Shift+*', 'Digit8')]).toEqual(['list', 'list']);
    expect(press('Ctrl+Shift+(', 'Digit9')).toBe('list');
    expect([press('Ctrl+\\'), press('Meta+\\')]).toEqual(['clearFormatting', 'clearFormatting']);
    expect([press('Alt+F10'), press('Ctrl+Alt+t', 'KeyT')]).toEqual(['toolbar', 'toolbar']);
    expect([press('Ctrl+s'), press('Meta+S')]).toEqual(['save', 'save']);
    expect(['Ctrl+z', 'Meta+z'].map((k) => press(k))).toEqual(['undo', 'undo']);
    expect(['Ctrl+y', 'Ctrl+Shift+Z'].map((k) => press(k))).toEqual(['redo', 'redo']);
  });

  it('leaves the rest to the page', () => {
    for (const key of [
      'Enter',
      's',
      '8',
      'Shift+*',
      'Ctrl+8',
      'Ctrl+Shift+S',
      'Ctrl+Alt+z',
      'F10',
    ]) {
      expect([key, press(key)]).toEqual([key, null]);
    }
  });
});
