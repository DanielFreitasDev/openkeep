import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import searchSvg from '../assets/icons/search-symbol.svg?raw';
import { Icon } from './Icon.js';

/** Keep waits this long before it says that a view is empty, or still loading. */
const LOADING_AFTER_MS = 218;

/** Centred as a block: in a narrow window its lines start together (Keep). */
const captionClass = 'font-display font-normal text-[22px] leading-7 max-md:text-center';

/**
 * Keep's empty state: a 120px glyph at 10% black (20% in a label's own view), a
 * fifth of the window and 20px under what comes before it (the header, the
 * composer's edge or the Trash's notice), and a Google Sans 22px caption 20px
 * below. The phone layer centers it in the view instead. While the notes are
 * still on their way it says that instead, under a magnifier.
 */
export function EmptyView({
  svg,
  text,
  afterComposer = false,
  ofLabel = false,
  heading = false,
  loading = false,
}: {
  svg: string;
  text: string;
  /** The caption is the page's h1 (a page with nothing else to say). */
  heading?: boolean;
  /** Under the composer, whose own margin already counts toward the distance. */
  afterComposer?: boolean;
  /** A label's own view, whose glyph Keep draws darker than the others. */
  ofLabel?: boolean;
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
        afterComposer ? 'pt-[calc(20vh+4px)] compact:pt-[calc(20vh+12px)]' : 'pt-[calc(20vh+20px)]'
      }`}
    >
      <Icon
        svg={loading ? searchSvg : svg}
        size={120}
        className={ofLabel && !loading ? 'text-(--k-empty-label-icon)' : 'text-(--k-empty-icon)'}
      />
      {loading ? (
        <p className={captionClass}>{t('loadingNotes')}</p>
      ) : heading ? (
        <h1 className={captionClass}>{text}</h1>
      ) : (
        <p className={captionClass}>{text}</p>
      )}
    </div>
  );
}
