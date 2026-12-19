import type { TipId } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { patchSettings, settingsQuery } from '../lib/queries.js';

/**
 * One of Keep's one-time tips: shown until it is dismissed, on this account
 * (settings.dismissedTips roams with the account). Hidden until the settings
 * have loaded, so a dismissed tip never flashes in.
 */
export function useTip(id: TipId): { shown: boolean; dismiss: () => void } {
  const queryClient = useQueryClient();
  const { data: settings } = useQuery(settingsQuery);
  const { mutate } = useMutation({
    mutationFn: (dismissedTips: TipId[]) => patchSettings({ dismissedTips }),
    onMutate: (dismissedTips) =>
      queryClient.setQueryData(settingsQuery.queryKey, (old) =>
        old ? { ...old, dismissedTips } : old,
      ),
  });
  const dismiss = useCallback(() => {
    const current = queryClient.getQueryData(settingsQuery.queryKey)?.dismissedTips ?? [];
    if (!current.includes(id)) mutate([...current, id]);
  }, [queryClient, mutate, id]);
  return { shown: settings !== undefined && !settings.dismissedTips.includes(id), dismiss };
}

/**
 * Keep offers the dark-theme card only to an account that has never turned
 * the dark theme on, so turning it on, from anywhere, retires the card.
 */
export function useRetireDarkPromo(dark: boolean): void {
  const { shown, dismiss } = useTip('dark-theme-promo');
  useEffect(() => {
    if (dark && shown) dismiss();
  }, [dark, shown, dismiss]);
}
