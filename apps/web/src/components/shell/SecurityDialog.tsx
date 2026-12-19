import { Dialog } from '@base-ui/react/dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { enUS, ptBR } from 'date-fns/locale';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { encode } from 'uqr';
import { authClient } from '../../lib/auth-client.js';
import { sessionQuery } from '../../lib/queries.js';
import { useUiStore } from '../../stores/ui.js';

const buttonClass =
  'rounded-full border border-(--outline) px-4 py-2 font-medium text-on-surface text-sm hover:bg-(--surface-hover) disabled:opacity-50';
const primaryButtonClass =
  'rounded-full bg-primary px-4 py-2 font-medium text-on-primary text-sm transition-opacity disabled:opacity-50';
const textButtonClass =
  'shrink-0 rounded px-3 py-2 font-medium text-on-surface text-sm hover:bg-(--surface-hover)';
const inputClass =
  'min-w-0 flex-1 rounded border border-(--outline) bg-surface px-3 py-2 text-on-surface text-sm outline-none focus:border-primary';

const passkeysQueryKey = ['passkeys'] as const;

interface StoredPasskey {
  id: string;
  name?: string | null;
  createdAt: string | Date;
}

/** An error from the auth client, as the sentence the dialog shows. */
function errorKey(code: string | undefined, status?: number): string {
  if (status === 429) return 'errorRateLimited';
  switch (code) {
    case 'SESSION_NOT_FRESH':
      return 'errorSessionNotFresh';
    case 'INVALID_PASSWORD':
      return 'errorWrongPassword';
    case 'INVALID_CODE':
      return 'errorWrongCode';
    // What the browser reports when its passkey sheet is closed (or times
    // out): NotAllowedError, which SimpleWebAuthn passes through.
    case 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY':
    case 'ERROR_CEREMONY_ABORTED':
    case 'AUTH_CANCELLED':
      return 'passkeyCancelled';
    case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
      return 'passkeyAlreadyAdded';
    default:
      return 'errorGeneric';
  }
}

/**
 * OpenKeep's own security settings — Keep has no such screen; a Google
 * account keeps this elsewhere. Passkeys and two-step verification (TOTP with
 * backup codes), both through Better Auth's plugins; every change is checked
 * server-side, the password where the plugin asks for it.
 */
export function SecurityDialog() {
  const { t, i18n } = useTranslation('security');
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);

  if (activeDialog !== 'security') return null;

  const dateLocale = i18n.language.startsWith('pt') ? ptBR : enUS;
  const stamp = (value: string | Date) => format(new Date(value), 'PP', { locale: dateLocale });

  return (
    <Dialog.Root open onOpenChange={(o) => !o && setActiveDialog(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--scrim)" />
        <Dialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,520px)] overflow-y-auto rounded-lg bg-surface p-6 shadow-(--elevation-3)">
          <Dialog.Title className="font-medium text-lg text-on-surface">{t('title')}</Dialog.Title>
          <p className="mt-1 text-on-surface-variant text-xs">{t('hint')}</p>
          <Passkeys stamp={stamp} />
          <TwoStepVerification />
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

function Passkeys({ stamp }: { stamp: (value: string | Date) => string }) {
  const { t } = useTranslation('security');
  const queryClient = useQueryClient();
  const passkeys = useQuery({
    queryKey: passkeysQueryKey,
    queryFn: async () => {
      const { data, error } = await authClient.passkey.listUserPasskeys();
      if (error) throw new Error(error.message);
      return (data ?? []) as StoredPasskey[];
    },
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; alert: boolean } | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: passkeysQueryKey });

  const add = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await authClient.passkey.addPasskey({ name: t('defaultPasskeyName') });
      if (error) {
        // A cancelled ceremony is the person's choice, not a failure: say what
        // happened (nothing was added) without the alarm of an error.
        const key = errorKey('code' in error ? error.code : undefined, error.status);
        setMessage({ text: t(key), alert: key !== 'passkeyCancelled' });
        return;
      }
      setMessage({ text: t('passkeyAdded'), alert: false });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const rename = async () => {
    if (!editing || editing.name.trim() === '') return;
    const { error } = await authClient.passkey.updatePasskey({
      id: editing.id,
      name: editing.name.trim(),
    });
    if (error) {
      setMessage({ text: t('errorGeneric'), alert: true });
      return;
    }
    setEditing(null);
    await refresh();
  };

  const remove = async (id: string) => {
    setConfirmId(null);
    const { error } = await authClient.passkey.deletePasskey({ id });
    if (error) {
      setMessage({ text: t('errorGeneric'), alert: true });
      return;
    }
    setMessage({ text: t('passkeyRemoved'), alert: false });
    await refresh();
  };

  return (
    <section className="mt-4" aria-labelledby="security-passkeys">
      <h3 id="security-passkeys" className="font-medium text-on-surface text-sm">
        {t('passkeysTitle')}
      </h3>
      <p className="mt-1 text-on-surface-variant text-xs">{t('passkeysDescription')}</p>
      {passkeys.data?.length === 0 && (
        <p className="mt-2 text-on-surface-variant text-sm">{t('noPasskeys')}</p>
      )}
      <ul className="mt-2 space-y-2">
        {passkeys.data?.map((pk) => (
          <li
            key={pk.id}
            className="flex flex-wrap items-center gap-3 rounded-lg border border-(--outline-variant) p-3"
          >
            {editing?.id === pk.id ? (
              <>
                <input
                  // biome-ignore lint/a11y/noAutofocus: the field the Rename button just opened
                  autoFocus
                  aria-label={t('passkeyName')}
                  className={inputClass}
                  value={editing.name}
                  maxLength={64}
                  onChange={(e) => setEditing({ id: pk.id, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void rename();
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setEditing(null);
                    }
                  }}
                />
                <button
                  type="button"
                  className={textButtonClass}
                  disabled={editing.name.trim() === ''}
                  onClick={() => void rename()}
                >
                  {t('save')}
                </button>
                <button type="button" className={textButtonClass} onClick={() => setEditing(null)}>
                  {t('common:cancel')}
                </button>
              </>
            ) : (
              <>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-on-surface text-sm">
                    {pk.name || t('defaultPasskeyName')}
                  </p>
                  <p className="mt-0.5 text-on-surface-variant text-xs">
                    {t('passkeyAddedOn', { date: stamp(pk.createdAt) })}
                  </p>
                </div>
                {confirmId === pk.id ? (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      className="rounded px-3 py-2 font-medium text-red-600 text-sm hover:bg-(--surface-hover) dark:text-red-400"
                      onClick={() => void remove(pk.id)}
                    >
                      {t('remove')}
                    </button>
                    <button
                      type="button"
                      className={textButtonClass}
                      onClick={() => setConfirmId(null)}
                    >
                      {t('common:cancel')}
                    </button>
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      className={textButtonClass}
                      aria-label={t('renameNamed', { name: pk.name || t('defaultPasskeyName') })}
                      onClick={() => setEditing({ id: pk.id, name: pk.name ?? '' })}
                    >
                      {t('rename')}
                    </button>
                    <button
                      type="button"
                      className={textButtonClass}
                      aria-label={t('removeNamed', { name: pk.name || t('defaultPasskeyName') })}
                      onClick={() => setConfirmId(pk.id)}
                    >
                      {t('remove')}
                    </button>
                  </div>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {message && (
        <p
          role={message.alert ? 'alert' : 'status'}
          className={`mt-2 text-sm ${message.alert ? 'text-red-600 dark:text-red-400' : 'text-on-surface-variant'}`}
        >
          {message.text}
        </p>
      )}
      <div className="mt-3">
        <button type="button" className={buttonClass} disabled={busy} onClick={() => void add()}>
          {t('addPasskey')}
        </button>
      </div>
    </section>
  );
}

type TwoStepStage =
  | { kind: 'idle' }
  | { kind: 'password'; purpose: 'enable' | 'disable' | 'codes' }
  | { kind: 'scan'; totpURI: string; backupCodes: string[] }
  | { kind: 'codes'; backupCodes: string[] };

function TwoStepVerification() {
  const { t } = useTranslation('security');
  const queryClient = useQueryClient();
  const { data: session } = useQuery(sessionQuery);
  const enabled = Boolean(
    (session?.user as { twoFactorEnabled?: boolean | null } | undefined)?.twoFactorEnabled,
  );
  const [stage, setStage] = useState<TwoStepStage>({ kind: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordId = useId();
  const codeId = useId();

  const reset = () => {
    setStage({ kind: 'idle' });
    setPassword('');
    setCode('');
    setError(null);
  };

  const refreshSession = () => queryClient.invalidateQueries({ queryKey: sessionQuery.queryKey });

  const submitPassword = async (purpose: 'enable' | 'disable' | 'codes') => {
    setBusy(true);
    setError(null);
    try {
      if (purpose === 'enable') {
        const { data, error: err } = await authClient.twoFactor.enable({ password });
        if (err || !data || !('totpURI' in data) || !data.totpURI) {
          setError(t(errorKey(err?.code, err?.status)));
          return;
        }
        setPassword('');
        setStage({ kind: 'scan', totpURI: data.totpURI, backupCodes: data.backupCodes ?? [] });
      } else if (purpose === 'disable') {
        const { error: err } = await authClient.twoFactor.disable({ password });
        if (err) {
          setError(t(errorKey(err.code, err.status)));
          return;
        }
        reset();
        await refreshSession();
      } else {
        const { data, error: err } = await authClient.twoFactor.generateBackupCodes({ password });
        if (err || !data) {
          setError(t(errorKey(err?.code, err?.status)));
          return;
        }
        setPassword('');
        setStage({ kind: 'codes', backupCodes: data.backupCodes });
      }
    } finally {
      setBusy(false);
    }
  };

  const confirmCode = async (backupCodes: string[]) => {
    setBusy(true);
    setError(null);
    try {
      const { error: err } = await authClient.twoFactor.verifyTotp({ code: code.trim() });
      if (err) {
        setError(t(errorKey(err.code, err.status)));
        return;
      }
      setCode('');
      setStage({ kind: 'codes', backupCodes });
      await refreshSession();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="mt-6 border-(--outline-variant) border-t pt-4"
      aria-labelledby="security-two-step"
    >
      <h3 id="security-two-step" className="font-medium text-on-surface text-sm">
        {t('twoStepTitle')}
      </h3>
      <p className="mt-1 text-on-surface-variant text-xs">{t('twoStepDescription')}</p>
      <p className="mt-2 text-on-surface text-sm">{enabled ? t('twoStepOn') : t('twoStepOff')}</p>

      {stage.kind === 'idle' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {enabled ? (
            <>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setStage({ kind: 'password', purpose: 'codes' })}
              >
                {t('newBackupCodes')}
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setStage({ kind: 'password', purpose: 'disable' })}
              >
                {t('turnOff')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={buttonClass}
              onClick={() => setStage({ kind: 'password', purpose: 'enable' })}
            >
              {t('turnOn')}
            </button>
          )}
        </div>
      )}

      {stage.kind === 'password' && (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submitPassword(stage.purpose);
          }}
        >
          <label htmlFor={passwordId} className="text-on-surface-variant text-sm">
            {t('passwordPrompt')}
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input
              id={passwordId}
              type="password"
              // biome-ignore lint/a11y/noAutofocus: the step the button just opened
              autoFocus
              autoComplete="current-password"
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="submit" className={primaryButtonClass} disabled={busy || !password}>
              {stage.purpose === 'disable' ? t('turnOff') : t('continue')}
            </button>
            <button type="button" className={textButtonClass} onClick={reset}>
              {t('common:cancel')}
            </button>
          </div>
        </form>
      )}

      {stage.kind === 'scan' && (
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmCode(stage.backupCodes);
          }}
        >
          <p className="text-on-surface text-sm">{t('scanInstructions')}</p>
          <div className="mt-3 flex flex-wrap items-start gap-4">
            <QrCode value={stage.totpURI} label={t('qrLabel')} />
            <div className="min-w-0 flex-1">
              <p className="text-on-surface-variant text-xs">{t('manualKey')}</p>
              <code className="mt-1 block break-all rounded bg-(--surface-hover) p-2 font-mono text-on-surface text-xs">
                {new URL(stage.totpURI).searchParams.get('secret')}
              </code>
            </div>
          </div>
          <label htmlFor={codeId} className="mt-3 block text-on-surface-variant text-sm">
            {t('codePrompt')}
          </label>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <input
              id={codeId}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              className={inputClass}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
            <button
              type="submit"
              className={primaryButtonClass}
              disabled={busy || code.length !== 6}
            >
              {t('verify')}
            </button>
            <button type="button" className={textButtonClass} onClick={reset}>
              {t('common:cancel')}
            </button>
          </div>
        </form>
      )}

      {stage.kind === 'codes' && <BackupCodes codes={stage.backupCodes} onDone={reset} />}

      {error && (
        <p role="alert" className="mt-2 text-red-600 text-sm dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useTranslation('security');
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 rounded-lg border border-(--outline) bg-(--surface-hover) p-3">
      <p className="font-medium text-on-surface text-sm">{t('backupCodesTitle')}</p>
      <p className="mt-1 text-on-surface-variant text-xs">{t('backupCodesHint')}</p>
      <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-on-surface text-sm">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className={buttonClass}
          onClick={() => {
            void navigator.clipboard.writeText(codes.join('\n')).then(() => setCopied(true));
          }}
        >
          {copied ? t('apiTokens:copied') : t('apiTokens:copy')}
        </button>
        <button type="button" className={primaryButtonClass} onClick={onDone}>
          {t('savedThem')}
        </button>
      </div>
    </div>
  );
}

/**
 * The otpauth:// URI as a QR code for an authenticator app. Drawn as one SVG
 * path from the encoded matrix — no innerHTML, no image URL for the CSP to
 * weigh — on a white tile with its quiet zone, so dark mode does not invert
 * what the camera has to read.
 */
function QrCode({ value, label }: { value: string; label: string }) {
  const { data, size } = encode(value, { ecc: 'M', border: 2 });
  let path = '';
  data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${x},${y}h1v1h-1z`;
    });
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      width="160"
      height="160"
      className="shrink-0 rounded bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
