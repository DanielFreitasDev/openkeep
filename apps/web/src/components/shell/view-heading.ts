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
