// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { opensOnPeople, setEditorOrigin, takeEditorOrigin } from './editor-origin.js';

it('hands a note its card, and whether it opens on its people, once', () => {
  const card = new DOMRect(10, 20, 240, 80);
  setEditorOrigin('a', card, true);
  expect(opensOnPeople('b')).toBe(false);
  expect(takeEditorOrigin('b')).toBeNull();
  // Asked as often as the note is rendered before it is on the screen.
  expect(opensOnPeople('a')).toBe(true);
  expect(opensOnPeople('a')).toBe(true);
  expect(takeEditorOrigin('a')).toBe(card);
  expect(opensOnPeople('a')).toBe(false);
  expect(takeEditorOrigin('a')).toBeNull();
});
