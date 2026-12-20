import { useId } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Keep's one-time tip band: 50px, under the editor's bar (or atop the note, for
 * the pin tip), with "Got it" on the right — blue #1a73e8 with white words in
 * the light theme, #8ab4f8 with #202124 in the dark one. Below `md` (the mobile
 * layer) there is no band.
 */
export function TipBand({
  text,
  onDismiss,
  edge = 'bottom',
}: {
  text: string;
  onDismiss: () => void;
  edge?: 'top' | 'bottom';
}) {
  const { t } = useTranslation('editor');
  // Two bands can show at once (the pin band atop a text note, another under
  // the bar), each with Keep's "Got it": the description says which tip it ends.
  const textId = useId();
  return (
    <div
      className={`relative flex flex-none items-center px-[15px] max-md:hidden ${
        // Atop the note Keep's band sits over the note's card: the editor's
        // full 600px from its outer top, and the card's own top edge shows as
        // a 1px line under it, in the editor's edge colour (measured
        // 2026-12-19).
        edge === 'top'
          ? '-mx-px -mt-px isolate h-[51px] border-b [border-bottom-color:inherit]'
          : 'h-[50px] rounded-b-lg bg-(--k-tip-band)'
      }`}
    >
      {edge === 'top' && (
        // The blue is a layer of its own behind the words: Chrome draws them
        // with subpixel antialiasing, as Keep's are, only when the box that
        // holds them has no rounded corners.
        <div aria-hidden="true" className="-z-10 absolute inset-0 rounded-t-lg bg-(--k-tip-band)" />
      )}
      <p
        id={textId}
        className="min-w-0 flex-1 font-sans text-(--k-tip-band-text) text-[13px] leading-[normal]"
      >
        {text}
      </p>
      <button
        type="button"
        aria-describedby={textId}
        onClick={onDismiss}
        // Keep's "Got it" is drawn greyscale beside the subpixel words; a
        // group opacity a hair under 1 has Chrome do the same.
        className={`h-9 flex-none rounded-[4px] px-6 font-display font-medium text-(--k-tip-band-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-current/10 focus-visible:bg-current/10 ${
          edge === 'top' ? 'opacity-[0.999]' : ''
        }`}
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
