import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../assets/icons/close.svg?raw';
import { Icon } from '../components/Icon.js';
import { useExtras } from './use-extras.js';

const buttonClass =
  'rounded-[4px] px-6 py-2 font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-close-hover) focus-visible:bg-(--k-close-hover)';

/**
 * "Hide checkboxes" on a list with ticked items: Keep asks first whether the
 * ticked items go ("Delete") or stay as lines ("Keep"); its ✕ calls the whole
 * thing off. Without ticked items — or with OpenKeep extras on, whose bullet
 * conversion keeps everything — it converts straight away.
 *
 * Returns the request function and the dialog to render next to the trigger.
 * `hide` does it, and hears whether it was asked for with the shortcut.
 */
export function useHideCheckboxes(
  hasChecked: () => boolean,
  hide: (how: { deleteChecked: boolean; byKey: boolean }) => void,
) {
  const { t } = useTranslation('editor');
  const extras = useExtras();
  const [asking, setAsking] = useState<{ byKey: boolean } | null>(null);

  const request = ({ byKey = false } = {}) => {
    if (!extras && hasChecked()) setAsking({ byKey });
    else hide({ deleteChecked: false, byKey });
  };
  const answer = (deleteChecked: boolean) => {
    setAsking(null);
    hide({ deleteChecked, byKey: asking?.byKey ?? false });
  };

  const dialog = (
    <AlertDialog.Root open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
      <AlertDialog.Portal>
        <AlertDialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 w-[430px] max-w-[calc(100vw-32px)] rounded-lg bg-surface px-6 pt-6 pb-2 shadow-(--elevation-3) outline-none">
          <AlertDialog.Title
            render={<p />}
            className="pb-6 font-sans text-(--k-menu-text) text-sm leading-5 tracking-[0.2px]"
          >
            {t('deleteCheckedItems')}
          </AlertDialog.Title>
          <div className="-ml-4 flex h-10 items-start justify-end">
            <button
              type="button"
              className={`${buttonClass} mr-4 text-(--k-close-text)`}
              onClick={() => answer(true)}
            >
              {t('common:delete')}
            </button>
            <button
              type="button"
              className={`${buttonClass} text-primary`}
              onClick={() => answer(false)}
            >
              {t('keepCheckedItems')}
            </button>
          </div>
          <AlertDialog.Close
            aria-label={t('common:cancel')}
            className="absolute top-2 right-2 flex h-[26px] w-[26px] items-center justify-center rounded-full text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)"
          >
            <Icon svg={closeSvg} size={18} />
          </AlertDialog.Close>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );

  return { request, dialog };
}
