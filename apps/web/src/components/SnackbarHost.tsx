import { useTranslation } from 'react-i18next';
import closeSvg from '../assets/icons/close-18.svg?raw';
import { useSnackbarStore } from '../stores/snackbar.js';
import { Icon } from './Icon.js';

/**
 * Keep's undo snackbar, measured on keep.google.com: 30px in from the
 * bottom-left corner, a #323232 card at least 452x64 with a 3px radius and a
 * short drop shadow; Roboto 14 text, a Google Sans "Desfazer" in amber and a
 * 26px close button. Measured again on 2026-12-19: 452x64 at (30, 806) in a
 * 900px-high window with an action, 452x54 without one ("Ação desfeita"),
 * background rgb(50, 50, 50).
 */
export function SnackbarHost() {
  const { t } = useTranslation('common');
  const snack = useSnackbarStore((s) => s.current);
  const dismiss = useSnackbarStore((s) => s.dismiss);
  const show = useSnackbarStore((s) => s.show);

  if (!snack) return null;

  return (
    <output
      className={`fixed bottom-[max(30px,env(safe-area-inset-bottom))] left-[max(30px,env(safe-area-inset-left))] z-50 flex ${snack.actionLabel ? 'min-h-16' : 'min-h-[54px]'} w-max min-w-[min(90vw,452px)] max-w-[min(90vw,640px)] items-center rounded-[3px] bg-(--k-snackbar-bg) py-[10px] pr-[10px] pl-[20px] font-sans text-(--k-snackbar-text) text-sm leading-[22.4px] shadow-[2px_2px_2px_0_rgba(0,0,0,0.2)] max-md:bottom-[calc(6rem+env(safe-area-inset-bottom))]`}
      aria-live="polite"
    >
      <span className="ml-1 min-w-0 flex-1">{snack.message}</span>
      {snack.actionLabel && snack.onAction && (
        <button
          type="button"
          className="ml-[5px] flex-none rounded-[4px] px-6 py-2 font-display font-medium text-(--k-snackbar-action) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-white/10 focus-visible:bg-white/10"
          onClick={() => {
            snack.onAction?.();
            dismiss(snack.id);
            // Keep confirms an undo in a snackbar of its own: "Action undone".
            if (snack.actionLabel === t('undo')) show({ message: t('actionUndone') });
          }}
        >
          {snack.actionLabel}
        </button>
      )}
      <button
        type="button"
        // Keep's name for it ("Dismiss"; pt-BR "Dispensar").
        aria-label={t('editor:dismiss')}
        data-tooltip={t('editor:dismiss')}
        className="mr-1 ml-[5px] flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full text-(--k-snackbar-text) outline-none hover:bg-white/10 focus-visible:bg-white/10"
        onClick={() => {
          snack.onDismiss?.();
          dismiss(snack.id);
        }}
      >
        <Icon svg={closeSvg} size={18} />
      </button>
    </output>
  );
}
