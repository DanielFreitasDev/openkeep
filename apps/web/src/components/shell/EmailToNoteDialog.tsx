import { Dialog } from '@base-ui/react/dialog';
import type { EmailToNote } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  disableEmailToNoteApi,
  emailToNoteQuery,
  enableEmailToNoteApi,
  setEmailSendersApi,
} from '../../lib/email-to-note-api.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';

const buttonClass =
  'rounded-full border border-(--outline) px-4 py-2 font-medium text-on-surface text-sm hover:bg-(--surface-hover) disabled:opacity-50';
const linkButtonClass =
  'rounded px-2 py-1 font-medium text-primary text-xs hover:bg-(--surface-hover) disabled:opacity-50';

/** A deliberately plain shape check; the server holds the real validator. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * OpenKeep extras → Email to note. The address is a bearer secret (anyone who
 * knows it AND sends from an allowed address adds notes), so it is masked
 * until revealed, like the calendar feed link, and rotating it is the whole
 * revocation story. Reached from the account menu, which only lists it with
 * extras on and a receiver configured on the instance.
 */
export function EmailToNoteDialog() {
  const { t } = useTranslation('emailToNote');
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const queryClient = useQueryClient();
  const show = useSnackbarStore((s) => s.show);
  const { data } = useQuery({ ...emailToNoteQuery, enabled: activeDialog === 'email-to-note' });

  const [revealed, setRevealed] = useState(false);
  const [sender, setSender] = useState('');
  const [senderError, setSenderError] = useState(false);

  const store = (next: EmailToNote) => queryClient.setQueryData(emailToNoteQuery.queryKey, next);

  const enable = useMutation({
    mutationFn: enableEmailToNoteApi,
    onSuccess: (next) => {
      store(next);
      setRevealed(true);
    },
  });
  const disable = useMutation({
    mutationFn: disableEmailToNoteApi,
    onSuccess: (next) => {
      store(next);
      setRevealed(false);
    },
  });
  const saveSenders = useMutation({
    mutationFn: setEmailSendersApi,
    onSuccess: store,
  });

  if (activeDialog !== 'email-to-note') return null;

  const close = () => {
    setRevealed(false);
    setSender('');
    setSenderError(false);
    setActiveDialog(null);
  };

  const address = data?.address ?? null;
  const senders = data?.senders ?? [];
  const masked = address?.replace(/\+[^@]+@/, '+••••••••••••••••••••••••••@') ?? '';

  const copy = async () => {
    if (!address) return;
    await navigator.clipboard.writeText(address);
    show({ message: t('copied') });
  };

  const addSender = () => {
    const next = sender.trim().toLowerCase();
    if (next === '') return;
    if (!EMAIL_RE.test(next)) {
      setSenderError(true);
      return;
    }
    setSenderError(false);
    if (!senders.includes(next)) saveSenders.mutate([...senders, next]);
    setSender('');
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--scrim)" />
        <Dialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,620px)] overflow-y-auto rounded-lg bg-surface p-6 shadow-(--elevation-3)">
          <Dialog.Title className="font-medium text-lg text-on-surface">{t('title')}</Dialog.Title>
          <p className="mt-1 text-on-surface-variant text-xs">{t('hint')}</p>

          {data && !data.available && (
            <p className="mt-4 text-on-surface text-sm">{t('unavailable')}</p>
          )}

          {data?.available && address === null && (
            <div className="mt-4">
              <button
                type="button"
                className={buttonClass}
                disabled={enable.isPending}
                onClick={() => enable.mutate()}
              >
                {t('enable')}
              </button>
            </div>
          )}

          {data?.available && address !== null && (
            <section className="mt-4">
              <h3 className="font-medium text-on-surface text-sm">{t('addressTitle')}</h3>
              <input
                type="text"
                readOnly
                aria-label={t('addressLabel')}
                value={revealed ? address : masked}
                className="mt-2 w-full rounded border border-(--outline) bg-transparent px-3 py-2 font-mono text-on-surface text-xs outline-none focus:border-primary"
                onFocus={(e) => e.currentTarget.select()}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className={linkButtonClass} onClick={() => void copy()}>
                  {t('copy')}
                </button>
                <button
                  type="button"
                  className={linkButtonClass}
                  aria-pressed={revealed}
                  onClick={() => setRevealed((r) => !r)}
                >
                  {revealed ? t('hide') : t('show')}
                </button>
                <button
                  type="button"
                  className={linkButtonClass}
                  disabled={enable.isPending}
                  onClick={() => enable.mutate()}
                >
                  {t('rotate')}
                </button>
                <button
                  type="button"
                  className="rounded px-2 py-1 font-medium text-red-600 text-xs hover:bg-(--surface-hover) disabled:opacity-50 dark:text-red-400"
                  disabled={disable.isPending}
                  onClick={() => disable.mutate()}
                >
                  {t('turnOff')}
                </button>
              </div>
              <p className="mt-2 text-on-surface-variant text-xs">
                {t('sizeNote', { size: data.maxSizeMb })}
              </p>
            </section>
          )}

          {data?.available && (
            <section className="mt-6 border-(--outline-variant) border-t pt-4">
              <h3 className="font-medium text-on-surface text-sm">{t('sendersTitle')}</h3>
              <p className="mt-1 text-on-surface-variant text-xs">{t('sendersHint')}</p>

              {senders.length === 0 ? (
                <p className="mt-2 text-on-surface-variant text-sm">{t('noSenders')}</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {senders.map((s) => (
                    <li key={s} className="flex items-center justify-between gap-2">
                      <span
                        className="min-w-0 break-all text-on-surface text-sm"
                        data-testid="email-sender"
                      >
                        {s}
                      </span>
                      <button
                        type="button"
                        className={linkButtonClass}
                        aria-label={t('removeSender', { email: s })}
                        disabled={saveSenders.isPending}
                        onClick={() => saveSenders.mutate(senders.filter((x) => x !== s))}
                      >
                        {t('remove')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {senders.length < LIMITS.inboundSendersPerUserMax && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={sender}
                    maxLength={254}
                    placeholder={t('senderPlaceholder')}
                    aria-label={t('senderLabel')}
                    aria-invalid={senderError}
                    aria-describedby={senderError ? 'email-sender-error' : undefined}
                    className="min-w-0 flex-1 rounded border border-(--outline) bg-surface px-3 py-2 text-on-surface text-sm outline-none focus:border-primary"
                    onChange={(e) => {
                      setSender(e.target.value);
                      setSenderError(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') addSender();
                    }}
                  />
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={sender.trim() === '' || saveSenders.isPending}
                    onClick={addSender}
                  >
                    {t('addSender')}
                  </button>
                </div>
              )}
              {senderError && (
                <p
                  id="email-sender-error"
                  role="alert"
                  className="mt-1 text-red-600 text-xs dark:text-red-400"
                >
                  {t('senderInvalid')}
                </p>
              )}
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
