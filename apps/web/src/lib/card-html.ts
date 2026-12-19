/**
 * A card's body is a preview: clicking anywhere on it opens the note, as in
 * Keep, so its links must be neither a tab stop nor a link to assistive tech
 * (a focusable link would also be a second control inside the card's open
 * area). They keep their look as `.note-link` spans; the open note has the
 * live links.
 */
export function inertLinks(html: string): string {
  if (!/<a[\s>]/i.test(html)) return html;
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const link of template.content.querySelectorAll('a')) {
    const span = document.createElement('span');
    span.className = 'note-link';
    span.append(...link.childNodes);
    link.replaceWith(span);
  }
  return template.innerHTML;
}
