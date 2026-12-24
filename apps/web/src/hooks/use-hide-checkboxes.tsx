import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '../components/notes/ConfirmDialog.js';
import { useExtras } from './use-extras.js';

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
  const answer = (deleteChecked: boolean) => hide({ deleteChecked, byKey: asking?.byKey ?? false });

  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => !open && setAsking(null)}
      text={t('deleteCheckedItems')}
      confirmLabel={t('keepCheckedItems')}
      cancelLabel={t('common:delete')}
      closable
      onConfirm={() => answer(false)}
      onCancel={() => answer(true)}
    />
  );

  return { request, dialog };
}
