/**
 * What the page is, for its one `h1`. Keep's header names the view only with
 * its logo, so the heading is visually hidden: it exists for screen readers and
 * their heading navigation (axe `page-has-heading-one`).
 */
export type ViewHeading =
  | { key: 'navNotes' | 'navReminders' | 'navArchive' | 'navTrash' | 'navTemplates' }
  | { key: 'searchPlaceholder' }
  | { label: string }
  | null;

export function viewHeading(pathname: string): ViewHeading {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { key: 'navNotes' };
  if (path === '/reminders') return { key: 'navReminders' };
  if (path === '/archive') return { key: 'navArchive' };
  if (path === '/trash') return { key: 'navTrash' };
  if (path === '/templates') return { key: 'navTemplates' };
  if (path === '/search') return { key: 'searchPlaceholder' };
  if (path.startsWith('/label/')) {
    const raw = path.slice('/label/'.length);
    try {
      return { label: decodeURIComponent(raw) };
    } catch {
      return { label: raw };
    }
  }
  return null;
}

/**
 * The name Keep's header shows in place of its logo and wordmark: the page's
 * own name on Archive, Reminders, Trash and a label (measured 2026-12-19:
 * "Arquivo", "Lembretes", "Lixeira", "okp-teste"), and Templates the same
 * way. Notes and the search screen keep the logo, so they have none.
 */
export function headerViewTitle(pathname: string): ViewHeading {
  const heading = viewHeading(pathname);
  if (heading === null || 'label' in heading) return heading;
  return heading.key === 'navNotes' || heading.key === 'searchPlaceholder' ? null : heading;
}
