import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useTranslation } from 'react-i18next';
import { useSessionLost } from '../../stores/session-lost.js';
import {
  alertAnswersClass,
  alertPopupClass,
  alertTextClass,
  alertTitleClass,
} from '../notes/ConfirmDialog.js';
import { dialogBlueButtonClass } from '../text-button.js';

/** Keep's word that the session is over, with nothing to do but start again (MATRIX SESS-01). */
export function SignedOutDialog() {
  const { t } = useTranslation('common');
  const lost = useSessionLost((s) => s.lost);
  return (
    <AlertDialog.Root open={lost}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-[70] bg-(--k-dialog-scrim)" />
        <AlertDialog.Popup className={`${alertPopupClass} z-[70]!`}>
          <AlertDialog.Title className={alertTitleClass}>{t('signedOut')}</AlertDialog.Title>
          <AlertDialog.Description className={alertTextClass}>
            {t('signedOutText')}
          </AlertDialog.Description>
          <div className={alertAnswersClass}>
            <button
              type="button"
              className={dialogBlueButtonClass}
              onClick={() => window.location.reload()}
            >
              {t('reload')}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
