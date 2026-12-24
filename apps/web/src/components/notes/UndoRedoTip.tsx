import { useTip } from '../../hooks/use-tip.js';
import { TipBand } from './TipBand.js';

/**
 * The one-time band Keep raises right after "Grab image text" has written into
 * the note (measured on keep.google.com): undo is how to take the words back.
 * `armed` is that moment; once up it stays for the open note until "Got it",
 * which retires it on the account like every other tip.
 */
export function UndoRedoTip({ armed }: { armed: boolean }) {
  const tip = useTip('undo-redo');
  if (!armed || !tip.shown) return null;
  return <TipBand tip="undo-redo" onGone={tip.dismiss} />;
}
