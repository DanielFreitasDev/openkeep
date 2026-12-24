/**
 * The header draws one search field or another by its width (the wide bar's,
 * the one that opens over a narrow header, the phone layout's); each carries
 * `data-search-field`.
 */

/** Puts the cursor in the field that is on the screen, if one is. */
export function focusSearchField(): void {
  for (const field of document.querySelectorAll<HTMLInputElement>('[data-search-field]')) {
    if (field.getClientRects().length > 0) {
      field.focus();
      return;
    }
  }
}

/** Whether the cursor is in a search field. */
export function inSearchField(): boolean {
  return document.activeElement?.hasAttribute('data-search-field') ?? false;
}

/** Takes the focus off the search field or one of its buttons, to the page. */
export function leaveSearchField(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
