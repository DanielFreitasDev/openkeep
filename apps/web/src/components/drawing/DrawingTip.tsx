import { useTranslation } from 'react-i18next';

/**
 * The drawing editor's one-time tip, measured on keep.google.com (1440×900): a
 * 452px dark snackbar 30px in from the bottom-left corner of the drawing
 * surface that waits for "Got it" (it never times out). Its words are Roboto
 * 14/22.4 in white, 24px from the left edge; "Got it" is Google Sans 500 14/20
 * in #ffbb00, 24px of padding either side, 14px from the right edge. Keep's dark
 * theme makes it #313235 with a #8ab4f8 "Got it".
 */
export function DrawingTip({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { t } = useTranslation('editor');
  return (
    <div className="absolute bottom-[30px] left-[30px] flex w-[452px] max-w-[calc(100%-60px)] items-center rounded-[3px] bg-[#323232] py-[14px] dark:bg-[#313235] pr-[14px] pl-6 shadow-[2px_2px_2px_rgb(0_0_0/0.2)] [font-family:Roboto,Arial,sans-serif]">
      <p role="status" className="min-w-0 flex-1 text-sm text-white leading-[22.4px]">
        {text}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className="ml-[5px] h-9 flex-none rounded-[4px] px-6 font-display font-medium text-[#ffbb00] text-sm leading-5 tracking-[0.25px] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#ffbb00] dark:text-[#8ab4f8] dark:focus-visible:outline-[#8ab4f8]"
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
