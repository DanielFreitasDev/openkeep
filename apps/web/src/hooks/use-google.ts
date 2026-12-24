import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../lib/api.js';
import {
  connectGoogle,
  copyToGoogleDocsApi,
  googleIntegrationQuery,
  setGoogleTasksSyncApi,
  takeGoogleReturn,
} from '../lib/google-api.js';
import { noteWritesSettled } from '../lib/note-queue.js';
import { metaQuery, sessionQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useUiStore } from '../stores/ui.js';

/**
 * Whether this instance offers the Google integrations (a Google client is
 * configured), and this account's connection. Without a Google client the
 * status is never fetched and nothing Google-related renders.
 */
export function useGoogleIntegration() {
  const { data: meta } = useQuery(metaQuery);
  const available = meta?.oauth.google === true;
  const { data: integration } = useQuery({ ...googleIntegrationQuery, enabled: available });
  return { available, integration: available ? integration : undefined };
}

/**
 * Keep's "Copy to Google Docs": "Copying to Google Docs" while Drive works,
 * then "Copied to Google Docs" with "Open Doc". Several notes make one Doc.
 * No tab opens by itself and the editor stays open. Without a grant it goes to Google's consent screen
 * and finishes the copy on the way back (`useGoogleReturn`).
 */
export function useCopyToGoogleDocs() {
  const { t } = useTranslation('editor');
  const stand = useSnackbarStore((s) => s.stand);
  const queryClient = useQueryClient();
  const { data: session } = useQuery(sessionQuery);
  const email = session?.user.email;

  return useCallback(
    async (noteIds: string[], opts: { connect?: boolean } = {}) => {
      const [first, ...others] = noteIds;
      if (first === undefined) return;
      const mayConnect = opts.connect ?? true;
      // One notice from start to end, there until it is closed (Keep). Closed
      // while the copy is under way, it comes back with the outcome.
      const key = `google-docs-${noteIds.join()}`;
      stand(key, { message: t('copyingToGoogleDocs'), busy: true, closable: true });
      try {
        // A save queued a moment ago (the editor flushes before calling)
        // must land first, or the Doc would hold the text before it.
        await new Promise((resolve) => setTimeout(resolve, 0));
        await Promise.all(noteIds.map(noteWritesSettled));
        const doc = await copyToGoogleDocsApi(first, {
          noteIds: others,
          name: t('googleDocName'),
        });
        stand(key, {
          message: t('copiedToGoogleDocs'),
          actionLabel: t('openDoc'),
          onAction: () => {
            window.open(doc.url, '_blank', 'noopener,noreferrer');
            stand(key, null);
          },
          closable: true,
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'google_not_connected' && mayConnect) {
          void queryClient.invalidateQueries({ queryKey: googleIntegrationQuery.queryKey });
          try {
            await connectGoogle(['docs'], { action: 'copy-doc', noteIds }, email);
            return;
          } catch {
            // Fall through to the error snackbar.
          }
        }
        stand(key, { message: t('copyToGoogleDocsFailed'), closable: true });
      }
    },
    [email, queryClient, stand, t],
  );
}

/**
 * Back from Google's consent screen: finish what was started (the copy, the
 * Tasks switch) or say why Google was not connected. Mounted once, in the shell.
 */
export function useGoogleReturn() {
  const { t } = useTranslation('google');
  const show = useSnackbarStore((s) => s.show);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const queryClient = useQueryClient();
  const { data: session } = useQuery(sessionQuery);
  const copy = useCopyToGoogleDocs();
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !session) return;
    done.current = true;
    const back = takeGoogleReturn();
    if (!back) return;
    void queryClient.invalidateQueries({ queryKey: googleIntegrationQuery.queryKey });
    if (back.error) {
      show({
        message:
          back.error === 'email_does_not_match'
            ? t('wrongAccount', { email: session.user.email })
            : back.error === 'access_denied'
              ? t('connectCancelled')
              : t('connectFailed'),
      });
      return;
    }
    const { pending } = back;
    if (pending.action === 'copy-doc') {
      // Once only: a second refusal is reported, not answered with another trip to Google.
      void copy(pending.noteIds, { connect: false });
    } else if (pending.action === 'tasks-sync') {
      setActiveDialog('google');
      void setGoogleTasksSyncApi(true)
        .then((next) => queryClient.setQueryData(googleIntegrationQuery.queryKey, next))
        .catch(() => show({ message: t('connectFailed') }));
    } else {
      setActiveDialog('google');
    }
  }, [copy, queryClient, session, setActiveDialog, show, t]);
}
