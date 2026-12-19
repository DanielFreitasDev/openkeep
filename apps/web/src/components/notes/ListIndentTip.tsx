import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTip } from '../../hooks/use-tip.js';

/**
 * Keep's one-time tip in a list, a blue band under the bar until "Got it".
 * Keep shows it in the composer and in an open list note alike, and only once
 * the list has a second row — measured on keep.google.com: one item never
 * shows it, pressing Enter in that item brings it up while the new row is
 * still empty, and once up it stays for that composer or note even if the row
 * goes again. Below `md` (the mobile layer) there is no band.
 */
export function ListIndentTip({ rows }: { rows: number }) {
  const { t } = useTranslation('editor');
  const tip = useTip('list-indent');
  const [reached, setReached] = useState(rows >= 2);
  useEffect(() => {
    if (rows >= 2) setReached(true);
  }, [rows]);
  if (!tip.shown || !(reached || rows >= 2)) return null;
  return (
    <div className="flex h-[50px] flex-none items-center rounded-b-lg bg-(--k-tip-band) px-[15px] max-md:hidden">
      <p className="min-w-0 flex-1 font-sans text-(--k-tip-band-text) text-[13px] leading-[normal]">
        {t('tipIndent')}
      </p>
      <button
        type="button"
        onClick={tip.dismiss}
        className="h-9 flex-none rounded-[4px] px-6 font-display font-medium text-(--k-tip-band-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-white/10 focus-visible:bg-white/10"
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
