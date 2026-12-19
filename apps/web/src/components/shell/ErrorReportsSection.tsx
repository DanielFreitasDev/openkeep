import type { UserSettings } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { metaQuery, patchSettings, settingsQuery } from '../../lib/queries.js';

/**
 * Settings → whether this browser may send crash reports. Only drawn when the
 * operator pointed the instance at an error-reporting endpoint; otherwise there
 * is nothing to opt out of. It applies at once, like the other OpenKeep
 * sections, and the server honours it again on its side.
 */
export function ErrorReportsSection() {
  const { t } = useTranslation('settings');
  const queryClient = useQueryClient();
  const { data: meta } = useQuery(metaQuery);
  const { data: settings } = useQuery(settingsQuery);

  const patch = useMutation({
    mutationFn: patchSettings,
    onMutate: (p) => {
      queryClient.setQueryData(settingsQuery.queryKey, (old): UserSettings | undefined =>
        old ? { ...old, ...p } : undefined,
      );
    },
    onSuccess: (data) => queryClient.setQueryData(settingsQuery.queryKey, data),
  });

  if (!meta?.errorReporting || !settings) return null;

  return (
    <section className="mt-4">
      <h3 className="font-medium text-on-surface-variant text-xs uppercase tracking-wide">
        {t('errorReports')}
      </h3>
      <p className="py-2 text-on-surface-variant text-sm">{t('errorReportsHint')}</p>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-on-surface text-sm">
        <input
          type="checkbox"
          className="h-[18px] w-[18px] accent-(--primary)"
          checked={settings.errorReports}
          onChange={(e) => patch.mutate({ errorReports: e.target.checked })}
        />
        {t('errorReportsToggle')}
      </label>
    </section>
  );
}
