import type { UserSettings } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAi } from '../../hooks/use-ai.js';
import { ApiError } from '../../lib/api.js';
import { patchSettings, settingsQuery } from '../../lib/queries.js';

/**
 * Settings → AI features: the account's opt-in, which nothing AI happens
 * without. Shown only when the instance has a provider (and extras are on),
 * and it names where the text goes — the host — before the box is ticked,
 * because agreeing to "AI" without knowing whose is not agreeing to much.
 * Applies at once, like the reminder times: the server acts on it (indexing
 * the notes, or deleting their vectors), so a Save button would only delay it.
 */
export function AiSection() {
  const { t } = useTranslation('ai');
  const queryClient = useQueryClient();
  const { data: settings } = useQuery(settingsQuery);
  const { offered, hosts } = useAi();
  // What the box shows while the PATCH is in flight: a controlled checkbox
  // would otherwise snap back for a frame before the cache catches up.
  const [pending, setPending] = useState<boolean | null>(null);

  const toggle = useMutation({
    mutationFn: (aiEnabled: boolean) => patchSettings({ aiEnabled }),
    onMutate: (aiEnabled) =>
      queryClient.setQueryData(settingsQuery.queryKey, (old): UserSettings | undefined =>
        old ? { ...old, aiEnabled } : old,
      ),
    onSuccess: (data) => queryClient.setQueryData(settingsQuery.queryKey, data),
    onError: () => void queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey }),
  });

  if (!offered || !settings) return null;
  const problem = toggle.error instanceof ApiError ? toggle.error.problem : null;

  return (
    <section className="mt-4" aria-labelledby="settings-ai-title">
      <h3
        id="settings-ai-title"
        className="font-medium text-on-surface-variant text-xs uppercase tracking-wide"
      >
        {t('settingsTitle')}
      </h3>
      <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-on-surface text-sm">
        {t('optIn')}
        <input
          type="checkbox"
          className="h-4 w-4 flex-none accent-(--primary)"
          checked={pending ?? settings.aiEnabled}
          aria-describedby="settings-ai-hint"
          onChange={(e) => {
            setPending(e.target.checked);
            toggle.mutate(e.target.checked, { onSettled: () => setPending(null) });
          }}
        />
      </label>
      <p id="settings-ai-hint" className="text-on-surface-variant text-xs leading-4">
        {t('optInHint', { hosts: hosts.join(', ') })}
      </p>
      {problem && (
        <p role="alert" className="mt-1 text-red-600 text-sm dark:text-red-400">
          {problem.detail ?? problem.title}
        </p>
      )}
    </section>
  );
}
