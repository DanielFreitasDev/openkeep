import cloudOffSvg from '@material-symbols/svg-700/outlined/cloud_off.svg?raw';
import { useTranslation } from 'react-i18next';
import { useIsOnline } from '../../hooks/use-online.js';
import { useSharingOff } from '../../hooks/use-sharing-off.js';
import { Icon } from '../Icon.js';

/**
 * Why nothing can be shared at the moment, if so: the page has no connection,
 * or sharing is turned off in Settings.
 */
export function useCannotShare(): string | null {
  const { t } = useTranslation('sharing');
  const online = useIsOnline();
  const sharing = useSharingOff();
  if (!online) return t('cannotShareOffline');
  return sharing.off ? t('sharingOff') : null;
}

/** That reason, next to the answers of the box or the dialog. */
export function CannotShare({ why }: { why: string | null }) {
  const online = useIsOnline();
  if (!why) return null;
  return (
    <span
      role="status"
      className="mr-[15px] flex min-w-0 items-center gap-[5px] font-sans text-(--k-collab-name) text-[11px] italic"
    >
      {!online && <Icon svg={cloudOffSvg} size={19} />}
      {why}
    </span>
  );
}
