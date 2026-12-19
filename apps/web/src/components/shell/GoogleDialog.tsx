import { Dialog } from '@base-ui/react/dialog';
import type { GoogleIntegration } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useGoogleIntegration } from '../../hooks/use-google.js';
import { ApiError } from '../../lib/api.js';
import {
  connectGoogle,
  disconnectGoogleApi,
  googleIntegrationQuery,
  setGoogleTasksSyncApi,
} from '../../lib/google-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';

const buttonClass =
  'rounded-full border border-(--outline) px-4 py-2 font-medium text-on-surface text-sm hover:bg-(--surface-hover) disabled:opacity-50';

/**
 * Account menu → Google. Keep is a Google app, so its Docs and Tasks hooks need
 * no setup; OpenKeep has its own accounts, so this is where the person sees
 * the Google connection, keeps reminders in Google Tasks, and disconnects.
 * Listed only when the instance has a Google client. Nothing is asked of
 * Google here up front: each scope is requested the first time its feature
 * is used.
 */
export function GoogleDialog() {
  const { t } = useTranslation('google');
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const queryClient = useQueryClient();
  const show = useSnackbarStore((s) => s.show);
  const { available, integration } = useGoogleIntegration();
  const { data: session } = useQuery(sessionQuery);
  const email = session?.user.email;

  const store = (next: GoogleIntegration) =>
    queryClient.setQueryData(googleIntegrationQuery.queryKey, next);

  const toggleSync = useMutation({
    mutationFn: setGoogleTasksSyncApi,
    onSuccess: store,
    onError: async (err, enabled) => {
      if (enabled && err instanceof ApiError && err.code === 'google_not_connected') {
        try {
          await connectGoogle(['tasks'], { action: 'tasks-sync' }, email);
          return;
        } catch {
          // reported below
        }
      }
      show({ message: t('connectFailed') });
    },
  });
  const disconnect = useMutation({
    mutationFn: disconnectGoogleApi,
    onSuccess: (next) => {
      store(next);
      show({ message: t('disconnected') });
    },
    onError: () => show({ message: t('connectFailed') }),
  });

  if (activeDialog !== 'google' || !available) return null;

  const status = integration?.status ?? 'disconnected';
  const reconnect = () =>
    void connectGoogle(
      integration?.tasksSync ? ['docs', 'tasks'] : ['docs'],
      { action: 'reconnect' },
      email,
    ).catch(() => show({ message: t('connectFailed') }));

  return (
    <Dialog.Root open onOpenChange={(o) => !o && setActiveDialog(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--scrim)" />
        <Dialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,560px)] overflow-y-auto rounded-lg bg-surface p-6 shadow-(--elevation-3)">
          <Dialog.Title className="font-medium text-lg text-on-surface">{t('title')}</Dialog.Title>
          <p className="mt-1 text-on-surface-variant text-xs">{t('hint')}</p>

          <section className="mt-4" aria-live="polite">
            <p className="text-on-surface text-sm" data-testid="google-status">
              {status === 'connected'
                ? t('statusConnected', { email })
                : status === 'reconnect'
                  ? t('statusReconnect')
                  : t('statusDisconnected')}
            </p>
            {status === 'reconnect' && (
              <button type="button" className={`${buttonClass} mt-2`} onClick={reconnect}>
                {t('reconnect')}
              </button>
            )}
          </section>

          <section className="mt-6 border-(--outline-variant) border-t pt-4">
            <h3 className="font-medium text-on-surface text-sm">{t('docsTitle')}</h3>
            <p className="mt-1 text-on-surface-variant text-xs">
              {integration?.docs ? t('docsAllowed') : t('docsNotYet')}
            </p>
          </section>

          <section className="mt-6 border-(--outline-variant) border-t pt-4">
            <h3 className="font-medium text-on-surface text-sm">{t('tasksTitle')}</h3>
            <label className="mt-2 flex items-center justify-between gap-4 text-on-surface text-sm">
              <span>{t('tasksSync')}</span>
              <input
                type="checkbox"
                className="h-[18px] w-[18px] flex-none accent-(--primary)"
                checked={integration?.tasksSync ?? false}
                disabled={toggleSync.isPending || integration === undefined}
                onChange={(e) => toggleSync.mutate(e.currentTarget.checked)}
              />
            </label>
            <p className="mt-1 text-on-surface-variant text-xs">{t('tasksHint')}</p>
          </section>

          {status !== 'disconnected' && (
            <section className="mt-6 border-(--outline-variant) border-t pt-4">
              <button
                type="button"
                className="rounded px-2 py-1 font-medium text-red-600 text-sm hover:bg-(--surface-hover) disabled:opacity-50 dark:text-red-400"
                disabled={disconnect.isPending}
                onClick={() => disconnect.mutate()}
              >
                {t('disconnect')}
              </button>
              <p className="mt-1 text-on-surface-variant text-xs">{t('disconnectHint')}</p>
            </section>
          )}

          <div className="mt-6 flex justify-end">
            <Dialog.Close className="rounded px-4 py-2 font-medium text-primary text-sm hover:bg-(--surface-hover)">
              {t('common:done')}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
