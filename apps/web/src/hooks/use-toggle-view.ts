import type { UserSettings } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { patchSettings, settingsQuery } from '../lib/queries.js';
import { announce } from '../stores/announcer.js';
import { useSelectionStore } from '../stores/selection.js';

/**
 * Between the grid and the list, by the header's button or Ctrl+G. The new one
 * starts at its top with nothing selected, and is said aloud (Keep's script,
 * 2026-12-22).
 */
export function useToggleView(): () => void {
  const { t } = useTranslation('shell');
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (viewMode: UserSettings['viewMode']) => patchSettings({ viewMode }),
    onMutate: (viewMode) => {
      queryClient.setQueryData(settingsQuery.queryKey, (old) => old && { ...old, viewMode });
      useSelectionStore.getState().clear();
      window.scrollTo({ top: 0 });
      announce(t('switchedTo', { layout: t(viewMode === 'grid' ? 'gridView' : 'listView') }));
    },
    onSuccess: (data) => queryClient.setQueryData(settingsQuery.queryKey, data),
  });
  return () => {
    const now = queryClient.getQueryData(settingsQuery.queryKey)?.viewMode ?? 'grid';
    mutate(now === 'grid' ? 'list' : 'grid');
  };
}
