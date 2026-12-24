import { Menu } from '@base-ui/react/menu';
import type { UserSettings } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useExtras } from '../../hooks/use-extras.js';
import { useGoogleIntegration } from '../../hooks/use-google.js';
import { adminMeQuery } from '../../lib/admin-api.js';
import { authClient } from '../../lib/auth-client.js';
import { emailToNoteQuery } from '../../lib/email-to-note-api.js';
import { hasUnsyncedChanges, wipeLocalData } from '../../lib/local-account.js';
import { patchSettings, sessionQuery, settingsQuery } from '../../lib/queries.js';
import { sessionEnding } from '../../stores/session-lost.js';
import { useUiStore } from '../../stores/ui.js';
import { keepMenuItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { ConfirmDialog } from '../notes/ConfirmDialog.js';

/**
 * The avatar. Keep's opens the Google account card; OpenKeep has its own
 * accounts, so this is where everything Keep has no equivalent for lives —
 * including the switch that brings OpenKeep's extra features into the rest of
 * the interface.
 */
export function AccountMenu() {
  const { t } = useTranslation('shell');
  const { data: session } = useQuery(sessionQuery);
  const queryClient = useQueryClient();
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const extras = useExtras();
  // Like labels and saved searches: the entry exists only for whoever it is
  // for — an instance with no ADMIN_EMAILS shows no sign of a panel.
  const { data: adminMe } = useQuery(adminMeQuery);
  // An OpenKeep extra, and one only an operator can make real: the entry
  // exists once extras are on AND this instance has a receiver configured.
  const { data: emailToNote } = useQuery({ ...emailToNoteQuery, enabled: extras });
  // Only on an instance with a Google client: elsewhere there is nothing to connect.
  const { available: google } = useGoogleIntegration();

  const user = session?.user;
  const initial = (user?.name || user?.email || '?').charAt(0).toUpperCase();

  const toggleExtras = useMutation({
    mutationFn: (next: boolean) => patchSettings({ openkeepExtras: next }),
    onMutate: (next) => {
      queryClient.setQueryData(settingsQuery.queryKey, (old): UserSettings | undefined =>
        old ? { ...old, openkeepExtras: next } : undefined,
      );
    },
    onSuccess: (data) => queryClient.setQueryData(settingsQuery.queryKey, data),
  });

  const [confirmSignOut, setConfirmSignOut] = useState(false);

  /**
   * Signing out removes everything this account kept in the browser — the
   * local copy of its notes, the outbox, queued media, drafts and the service
   * worker's copies of its API responses (DECISIONS #63) — so the next person
   * to sign in here finds nothing of it. A full page load afterwards leaves no
   * in-memory trace either.
   */
  const signOut = async () => {
    sessionEnding();
    await authClient.signOut().catch(() => undefined);
    queryClient.setQueryData(sessionQuery.queryKey, null);
    await wipeLocalData();
    queryClient.clear();
    window.location.assign('/login');
  };

  // Unsynced work would go with the local data: ask first.
  const requestSignOut = () => {
    if (hasUnsyncedChanges(queryClient)) setConfirmSignOut(true);
    else void signOut();
  };

  return (
    <>
      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        text={t('signOutUnsynced')}
        confirmLabel={t('signOut')}
        onConfirm={() => void signOut()}
      />
      <Menu.Root modal={false}>
        <Menu.Trigger
          aria-label={t('account')}
          data-tooltip={t('account')}
          className="flex h-10 w-10 items-center justify-center rounded-full p-1 outline-(--k-bar-focus) transition-[background-color] duration-300 ease-out hover:bg-(--k-bar-hover) focus:bg-(--k-bar-focused) focus-visible:outline-1 active:bg-(--k-bar-pressed) data-[popup-open]:bg-(--k-bar-focused)"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary font-medium text-on-primary text-sm">
            {initial}
          </span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="z-50" sideOffset={6} align="end">
            <Menu.Popup className={`${keepMenuPopupClass} min-w-64`}>
              <div className="border-(--outline-variant) border-b px-[18px] pt-1 pb-3">
                <div className="font-display font-medium text-on-surface text-sm">{user?.name}</div>
                <div className="text-on-surface-variant text-xs">{user?.email}</div>
              </div>
              <Menu.CheckboxItem
                className={`${keepMenuItemClass} justify-between gap-6`}
                checked={extras}
                onCheckedChange={(next) => toggleExtras.mutate(next)}
                closeOnClick={false}
              >
                {t('openkeepExtras')}
                <Menu.CheckboxItemIndicator
                  keepMounted
                  className="text-primary data-[unchecked]:invisible"
                >
                  ✓
                </Menu.CheckboxItemIndicator>
              </Menu.CheckboxItem>
              <Menu.Item
                className={keepMenuItemClass}
                onClick={() => setActiveDialog('import-export')}
              >
                {t('importExport')}
              </Menu.Item>
              <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('security')}>
                {t('security')}
              </Menu.Item>
              <Menu.Item
                className={keepMenuItemClass}
                onClick={() => setActiveDialog('api-tokens')}
              >
                {t('apiTokens')}
              </Menu.Item>
              <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('webhooks')}>
                {t('webhooks')}
              </Menu.Item>
              {extras && emailToNote?.available && (
                <Menu.Item
                  className={keepMenuItemClass}
                  onClick={() => setActiveDialog('email-to-note')}
                >
                  {t('emailToNote')}
                </Menu.Item>
              )}
              {google && (
                <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('google')}>
                  {t('google')}
                </Menu.Item>
              )}
              {adminMe?.admin && (
                <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('admin')}>
                  {t('administration')}
                </Menu.Item>
              )}
              <Menu.Item className={keepMenuItemClass} onClick={requestSignOut}>
                {t('signOut')}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </>
  );
}
