import { useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { viewHeading } from './view-heading.js';

/** The page's one `h1`, visually hidden (see view-heading.ts). */
export function ViewHeading() {
  const { t } = useTranslation('shell');
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const heading = viewHeading(pathname);
  if (heading === null) return null;
  return <h1 className="sr-only">{'label' in heading ? heading.label : t(heading.key)}</h1>;
}
