import { useTranslation } from 'react-i18next';

/**
 * Keep's one-time tip band: blue, 50px, under the editor's bar, with "Got it"
 * on the right. Below `md` (the mobile layer) there is no band.
 */
export function TipBand({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { t } = useTranslation('editor');
  return (
    <div className="flex h-[50px] flex-none items-center rounded-b-lg bg-(--k-tip-band) px-[15px] max-md:hidden">
      <p className="min-w-0 flex-1 font-sans text-(--k-tip-band-text) text-[13px] leading-[normal]">
        {text}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className="h-9 flex-none rounded-[4px] px-6 font-display font-medium text-(--k-tip-band-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-white/10 focus-visible:bg-white/10"
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
