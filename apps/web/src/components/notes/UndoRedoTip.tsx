import { useTranslation } from 'react-i18next';
import { useTip } from '../../hooks/use-tip.js';
import { TipBand } from './TipBand.js';

/**
 * Keep names the modifier the way the keyboard does: ⌘ on a Mac, Ctrl
 * elsewhere (its message reads "{modifierKey}+Z").
 */
const MODIFIER =
  typeof navigator !== 'undefined' && navigator.userAgent.includes('Macintosh') ? '⌘' : 'Ctrl';

/**
 * The one-time band Keep raises right after "Grab image text" has written into
 * the note (measured on keep.google.com): undo is how to take the words back.
 * `armed` is that moment; once up it stays for the open note until "Got it",
 * which retires it on the account like every other tip.
 */
export function UndoRedoTip({ armed }: { armed: boolean }) {
  const { t } = useTranslation('editor');
  const tip = useTip('undo-redo');
  if (!armed || !tip.shown) return null;
  return <TipBand text={t('tipUndoRedo', { key: MODIFIER })} onDismiss={tip.dismiss} />;
}
