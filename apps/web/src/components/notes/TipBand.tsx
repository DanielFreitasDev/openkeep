import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type BandTipId, useDismissTip } from '../../hooks/use-tip.js';

const TEXTS = {
  'list-indent': 'tipIndent',
  'pin-notes': 'tipPin',
  'quick-labels': 'tipQuickLabels',
  'undo-redo': 'tipUndoRedo',
} as const satisfies Record<BandTipId, string>;

/**
 * Keep names the modifier the way the keyboard does: ⌘ on a Mac, Ctrl
 * elsewhere (its message reads "{modifierKey}+Z").
 */
const MODIFIER =
  typeof navigator !== 'undefined' && navigator.userAgent.includes('Macintosh') ? '⌘' : 'Ctrl';

/** How long a band takes to come or go on Keep. */
const FADE_MS = 218;

/**
 * Keep's one-time tip band: 50px, under the editor's bar (or atop the note, for
 * the pin tip), with "Got it" on the right — blue #1a73e8 with white words in
 * the light theme, #8ab4f8 with #202124 in the dark one. Below `md` (the mobile
 * layer) there is no band.
 */
export function TipBand({ tip, onGone }: { tip: BandTipId; onGone: () => void }) {
  const { t } = useTranslation('editor');
  const dismiss = useDismissTip();
  const textId = useId();
  const atTop = tip === 'pin-notes';
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onGone, FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, onGone]);
  return (
    <div
      data-tip-band={tip}
      className={`relative flex flex-none items-center px-[15px] transition-opacity duration-[218ms] ease-linear max-md:hidden starting:opacity-0 ${
        leaving ? 'opacity-0' : ''
      } ${
        // Atop the note Keep's band sits over the note's card: the editor's
        // full 600px from its outer top, and the card's own top edge shows as
        // a 1px line under it, in the editor's edge colour (measured
        // 2026-12-19).
        atTop
          ? '-mx-px -mt-px isolate h-[51px] border-b [border-bottom-color:inherit]'
          : 'h-[50px] rounded-b-lg bg-(--k-tip-band)'
      }`}
    >
      {atTop && (
        // The blue is a layer of its own behind the words: Chrome draws them
        // with subpixel antialiasing, as Keep's are, only when the box that
        // holds them has no rounded corners.
        <div aria-hidden="true" className="-z-10 absolute inset-0 rounded-t-lg bg-(--k-tip-band)" />
      )}
      <p
        id={textId}
        className="min-w-0 flex-1 font-sans text-(--k-tip-band-text) text-[13px] leading-[normal]"
      >
        {t(TEXTS[tip], { key: MODIFIER })}
      </p>
      <button
        type="button"
        aria-describedby={textId}
        onClick={() => {
          dismiss(tip);
          setLeaving(true);
        }}
        // Keep's "Got it" is drawn greyscale beside the subpixel words; a
        // group opacity a hair under 1 has Chrome do the same.
        className={`h-9 flex-none rounded-[4px] px-6 font-display font-medium text-(--k-tip-band-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-current/10 focus-visible:bg-current/10 ${
          atTop ? 'opacity-[0.999]' : ''
        }`}
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
