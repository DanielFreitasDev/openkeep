import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { patchSettings, settingsQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';

/**
 * Whether sharing is turned off in Settings. Keep then dims the Collaborator
 * button, and a click on it says why, with the way to turn sharing on (MATRIX
 * SHARE-07).
 */
export function useSharingOff(): { off: boolean; explain: () => void } {
  const { t } = useTranslation('sharing');
  const queryClient = useQueryClient();
  const { data: settings } = useQuery(settingsQuery);

  const turnOn = async () => {
    try {
      const saved = await patchSettings({ sharingEnabled: true });
      queryClient.setQueryData(settingsQuery.queryKey, saved);
    } catch {
      useSnackbarStore.getState().show({ message: t('common:saveFailed') });
    }
  };
  const explain = () => {
    const snackbar = useSnackbarStore.getState();
    const message = t('sharingOff');
    if (snackbar.current?.message === message) return;
    snackbar.show({ message, actionLabel: t('turnOnSharing'), onAction: () => void turnOn() });
  };
  return { off: settings?.sharingEnabled === false, explain };
}
