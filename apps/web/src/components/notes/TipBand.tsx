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
      className={`relative flex h-[50px] flex-none items-center bg-(--k-tip-band) px-[15px] max-md:hidden ${
        edge === 'top' ? 'rounded-t-lg' : 'rounded-b-lg'
      }`}
    >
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
        className="h-9 flex-none rounded-[4px] px-6 font-display font-medium text-(--k-tip-band-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-current/10 focus-visible:bg-current/10"
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
