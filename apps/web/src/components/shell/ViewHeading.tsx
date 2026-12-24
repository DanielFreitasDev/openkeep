import { useRouterState } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { isSameView } from '../../hooks/use-view-change.js';
import { announce } from '../../stores/announcer.js';
import { viewHeading } from './view-heading.js';

/**
 * The page's one `h1`, visually hidden (see view-heading.ts). Moving to
 * another drawer view also says so, as Keep does: "Switched to Archive view",
 * "Alternada para visualização Arquivo" — not on the first page load. A label's
 * says that it is one.
 */
export function ViewHeading() {
  const { t } = useTranslation('shell');
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const heading = viewHeading(pathname);
  const name = heading === null ? null : 'label' in heading ? heading.label : t(heading.key);
  const isView = heading !== null && !('key' in heading && heading.key === 'searchPlaceholder');
  const isLabel = heading !== null && 'label' in heading;
  const shown = useRef<string | null>(null);

  useEffect(() => {
    const previous = shown.current;
    shown.current = pathname;
    if (previous === null || isSameView(previous, pathname) || !isView || name === null) return;
    announce(
      isLabel ? t('switchedToLabelView', { label: name }) : t('switchedToView', { view: name }),
    );
  }, [pathname, isView, isLabel, name, t]);

  if (name === null) return null;
  return <h1 className="sr-only">{name}</h1>;
}
