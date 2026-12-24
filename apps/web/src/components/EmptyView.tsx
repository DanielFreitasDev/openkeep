import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import searchSvg from '../assets/icons/search.svg?raw';
import { Icon } from './Icon.js';

/** Keep waits this long before it says that a view is empty, or still loading. */
const LOADING_AFTER_MS = 218;

/**
 * Keep's empty state: a 120px glyph at 10% black, 200px under what comes
 * before it (the header, or the composer's edge), and a Google Sans 22px
 * caption 20px below. The phone layer centers it in the view instead. While
 * the notes are still on their way it says that instead, under a magnifier.
 */
export function EmptyView({
  svg,
  text,
  afterComposer = false,
  heading = false,
  loading = false,
}: {
  svg: string;
  text: string;
  /** The caption is the page's h1 (a page with nothing else to say). */
  heading?: boolean;
  /** Under the composer, whose own 16px margin already counts toward the 200. */
  afterComposer?: boolean;
  /** Nothing has arrived yet, so nothing can be said about the view. */
  loading?: boolean;
}) {
  const { t } = useTranslation('notes');
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setWaited(true), LOADING_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  if (loading && !waited) return null;
  return (
    <div
      className={`flex flex-col items-center gap-5 text-on-surface-variant max-md:min-h-[60vh] max-md:justify-center max-md:pt-0 ${
        afterComposer ? 'pt-[184px]' : 'pt-[200px]'
      }`}
    >
      <Icon svg={loading ? searchSvg : svg} size={120} className="text-(--k-empty-icon)" />
      {loading ? (
        <p className="text-center font-display text-[22px] leading-7">{t('loadingNotes')}</p>
      ) : heading ? (
        <h1 className="text-center font-display font-normal text-[22px] leading-7">{text}</h1>
      ) : (
        <p className="text-center font-display text-[22px] leading-7">{text}</p>
      )}
    </div>
  );
}
