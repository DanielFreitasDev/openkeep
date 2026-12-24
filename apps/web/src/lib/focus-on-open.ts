/**
 * `ref` of the field that takes the caret as its popup opens. Not `autoFocus`:
 * a popup starts at the top of the document and moves to its button after, and
 * the browser would scroll the page up to it.
 */
export function focusOnOpen(field: HTMLElement | null) {
  field?.focus({ preventScroll: true });
}
