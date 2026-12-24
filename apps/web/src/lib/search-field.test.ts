// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { focusSearchField, inSearchField } from './search-field.js';

afterEach(() => document.body.replaceChildren());

it('puts the cursor in the search field that is on the screen', () => {
  const field = (shown: boolean) => {
    const input = document.createElement('input');
    input.dataset.searchField = '';
    vi.spyOn(input, 'getClientRects').mockReturnValue((shown ? [{}] : []) as never);
    document.body.append(input);
    return input;
  };
  const wide = field(false);
  focusSearchField();
  expect(inSearchField()).toBe(false);
  const narrow = field(true);
  focusSearchField();
  expect(document.activeElement).toBe(narrow);
  expect(document.activeElement).not.toBe(wide);
  expect(inSearchField()).toBe(true);
});
