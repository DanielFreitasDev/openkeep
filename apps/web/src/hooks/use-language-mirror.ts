import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { patchSettings, settingsQuery } from '../lib/queries.js';

/**
 * Tells the server which language this browser shows, so the mail it sends
 * on the person's behalf — "Note shared with you" (SHARE-04) — is written in
 * it. Only when it differs, so a settled account costs nothing per load.
 */
export function useLanguageMirror() {
  const { i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useQuery(settingsQuery);
  const language = i18n.language;
  useEffect(() => {
    if (!settings || settings.language === language) return;
    patchSettings({ language })
      .then((updated) => queryClient.setQueryData(settingsQuery.queryKey, updated))
      .catch(() => undefined); // Retried on the next load; mail falls back to English.
  }, [settings, language, queryClient]);
}
