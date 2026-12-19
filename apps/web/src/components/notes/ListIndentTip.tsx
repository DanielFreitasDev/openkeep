import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTip } from '../../hooks/use-tip.js';
import { TipBand } from './TipBand.js';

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
  return <TipBand text={t('tipIndent')} onDismiss={tip.dismiss} />;
}
