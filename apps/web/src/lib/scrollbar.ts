/**
 * The width of the page's vertical scrollbar, wherever the page scrolls.
 *
 * OpenKeep scrolls on <body> (it wears Keep's scrollbar), where the root's
 * `innerWidth - clientWidth` reads 0; the root is still counted for a page
 * that scrolls the root instead.
 */
export function scrollbarGutter(
  view: { innerWidth: number },
  root: { clientWidth: number },
  body: { offsetWidth: number; clientWidth: number },
): number {
  return Math.max(view.innerWidth - root.clientWidth, body.offsetWidth - body.clientWidth, 0);
}
