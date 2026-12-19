import { useTranslation } from 'react-i18next';

/**
 * The drawing editor's one-time tip, measured on keep.google.com: a dark
 * snackbar 30px in from the bottom-left corner of the drawing surface that
 * waits for "Got it" (it never times out) — 452×73 at 1440×900.
 */
export function DrawingTip({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  const { t } = useTranslation('editor');
  return (
    <div
      role="status"
      className="absolute bottom-[30px] left-[30px] flex min-h-[73px] w-[452px] max-w-[calc(100%-60px)] items-center gap-4 rounded-[2px] bg-[#323232] py-3 pr-[31px] pl-6 text-sm text-white leading-[23px] shadow-(--elevation-3) [font-family:Roboto,Arial,sans-serif]"
    >
      <p className="min-w-0 max-w-[340px] flex-1">{text}</p>
      <button
        type="button"
        onClick={onDismiss}
        className="ml-auto h-9 flex-none rounded-[2px] px-2 font-medium text-[#fbbc04] text-sm outline-none hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#fbbc04]"
      >
        {t('tipGotIt')}
      </button>
    </div>
  );
}
