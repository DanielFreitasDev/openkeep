import { Dialog } from '@base-ui/react/dialog';
import type {
  Collaborator,
  FullNote,
  InviteRole,
  KeepSharee,
  KeepShareeOutcome,
  ShareKeepShareesResult,
} from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { canEditContent, canTakeOff } from '../../lib/note-permissions.js';
import { sessionQuery } from '../../lib/queries.js';
import { Select } from '../Select.js';
import { CannotShare, useCannotShare } from './CannotShare.js';
import { PublicLinkSection } from './PublicLinkSection.js';

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collaborators: Collaborator[];
  isOwner: boolean;
  /** I can add people and take them off: whoever edits the note, as on Keep. */
  mayShare: boolean;
  inviting?: boolean;
  /** Line under the title — the bulk path says how many notes it will share. */
  subtitle?: string;
  /** Absent on the bulk path, where there is no single note to link to. */
  noteId?: string;
  onInvite: (emails: string[], role: InviteRole) => void;
  onRemove: (userId: string) => void;
  /** Absent on the bulk path: permission is per membership, per note. */
  onRole?: (userId: string, role: InviteRole) => void;
  /** Who Keep had the (imported) note shared with — information, nobody was invited. */
  keepSharees?: KeepSharee[];
  /** Share again with these people, or with everyone remembered when none are named. */
  onShareKeepSharees?: (emails?: string[]) => Promise<ShareKeepShareesResult>;
  /** Forget one remembered person, or all of them. */
  onForgetKeepSharees?: (email?: string) => void;
}

/** The two levels the owner hands out; `collaborator` is the editor level. */
const ROLES: InviteRole[] = ['collaborator', 'viewer'];

/**
 * The Collaborators dialog of OpenKeep extras, where everything takes effect at
 * once: invitations, permission levels and the public link. (Keep's own is
 * `KeepShareBox`.) Controlled, so the composer can collect collaborators before
 * the note exists.
 */
export function ShareDialog({
  open,
  onOpenChange,
  collaborators,
  isOwner,
  mayShare,
  inviting = false,
  subtitle,
  noteId,
  onInvite,
  onRemove,
  onRole,
  keepSharees,
  onShareKeepSharees,
  onForgetKeepSharees,
}: ShareDialogProps) {
  const { t } = useTranslation('sharing');
  const { data: session } = useQuery(sessionQuery);
  const cannotShare = useCannotShare();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('collaborator');
  const myId = session?.user.id;

  const roleOptions = ROLES.map((r) => ({ value: r, label: t(`role_${r}`) }));

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-(--scrim)" />
        <Dialog.Popup className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 flex max-h-[70vh] w-[min(92vw,440px)] flex-col rounded-lg bg-surface shadow-(--elevation-3)">
          <Dialog.Title className="px-6 pt-5 pb-2 font-medium text-lg text-on-surface">
            {t('title')}
          </Dialog.Title>
          {subtitle && <p className="px-6 pb-1 text-on-surface-variant text-sm">{subtitle}</p>}

          <div className="flex-1 overflow-y-auto px-4 pb-2">
            {collaborators.map((c) => (
              <div key={c.userId} className="flex items-center gap-3 rounded-lg px-2 py-2">
                <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-primary font-medium text-on-primary text-sm">
                  {(c.name || c.email).charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-on-surface text-sm">
                    {c.name}
                    {c.userId === myId && ` (${t('you')})`}
                  </span>
                  <span className="block truncate text-on-surface-variant text-xs">
                    {c.role === 'owner' ? t('ownerBadge') : c.email}
                  </span>
                </span>
                {/* Permission levels: Keep's collaborators can all edit. */}
                {c.role !== 'owner' &&
                  (isOwner && onRole ? (
                    <Select
                      value={c.role as InviteRole}
                      options={roleOptions}
                      label={t('permissionFor', { name: c.name || c.email })}
                      className="flex-none"
                      onChange={(next) => onRole(c.userId, next)}
                    />
                  ) : (
                    <span className="text-on-surface-variant text-xs">{t(`role_${c.role}`)}</span>
                  ))}
                {canTakeOff(c, { id: myId, isOwner, mayShare }) && (
                  <button
                    type="button"
                    className="rounded px-2 py-1 font-medium text-primary text-xs hover:bg-(--surface-hover)"
                    onClick={() => onRemove(c.userId)}
                  >
                    {c.userId === myId ? t('leave') : t('remove')}
                  </button>
                )}
              </div>
            ))}

            {mayShare && (
              <form
                className="mt-2 flex items-center gap-2 px-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (email.trim()) {
                    onInvite([email.trim()], role);
                    setEmail('');
                  }
                }}
              >
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('emailPlaceholder')}
                  aria-label={t('emailPlaceholder')}
                  className="h-10 w-full border-(--outline-variant) border-b bg-transparent text-on-surface text-sm outline-none focus:border-(--primary)"
                />
                <Select
                  value={role}
                  options={roleOptions}
                  label={t('permission')}
                  className="flex-none"
                  onChange={setRole}
                />
                <button
                  type="submit"
                  disabled={inviting || cannotShare !== null || email.trim() === ''}
                  className="rounded px-3 py-2 font-medium text-primary text-sm hover:bg-(--surface-hover) disabled:opacity-40"
                >
                  {t('invite')}
                </button>
              </form>
            )}

            {isOwner && keepSharees && keepSharees.length > 0 && (
              <KeepShareesSection
                sharees={keepSharees}
                collaborators={collaborators}
                {...(onShareKeepSharees ? { onShare: onShareKeepSharees } : {})}
                {...(onForgetKeepSharees ? { onForget: onForgetKeepSharees } : {})}
              />
            )}

            {/* Keep shares with accounts only. */}
            {isOwner && noteId && <PublicLinkSection noteId={noteId} />}
          </div>

          <div className="flex items-center justify-end px-4 pb-4">
            <CannotShare why={cannotShare} />
            <Dialog.Close className="rounded px-4 py-2 font-medium text-primary text-sm hover:bg-(--surface-hover)">
              {t('common:done')}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const OUTCOME_KEY: Partial<Record<KeepShareeOutcome, string>> = {
  already_shared: 'keepAdded',
  no_account: 'keepNoAccount',
  not_accepting: 'keepNotAccepting',
  limit_reached: 'keepLimit',
  sharing_disabled: 'keepSharingOff',
  failed: 'keepFailed',
};

/**
 * "Shared in Keep with …": the people an imported note was shared with in
 * Google Keep. Nothing was sent when it was imported; each row (or the button
 * for all of them) is the owner's explicit decision to share it here, through
 * the same path as typing the address. A person with no account on this
 * instance stays listed with the reason, so the answer is not lost.
 */
function KeepShareesSection({
  sharees,
  collaborators,
  onShare,
  onForget,
}: {
  sharees: KeepSharee[];
  collaborators: Collaborator[];
  onShare?: (emails?: string[]) => Promise<ShareKeepShareesResult>;
  onForget?: (email?: string) => void;
}) {
  const { t } = useTranslation('sharing');
  const [outcomes, setOutcomes] = useState<Record<string, KeepShareeOutcome>>({});
  const [busy, setBusy] = useState(false);

  const added = new Set(collaborators.map((c) => c.email.toLowerCase()));
  const pending = sharees.filter((s) => !added.has(s.email));

  const share = async (emails?: string[]) => {
    if (!onShare) return;
    setBusy(true);
    try {
      const { results } = await onShare(emails);
      setOutcomes((prev) => ({
        ...prev,
        ...Object.fromEntries(results.map((r) => [r.email, r.outcome])),
      }));
    } catch {
      // the mutation already told the person (snackbar); the rows stay as they were
    } finally {
      setBusy(false);
    }
  };

  const linkButton =
    'rounded px-2 py-1 font-medium text-primary text-xs hover:bg-(--surface-hover) disabled:opacity-40';

  return (
    <section
      className="mt-3 border-(--outline-variant) border-t px-2 pt-3"
      aria-labelledby="keep-sharees-title"
    >
      <h3 id="keep-sharees-title" className="font-medium text-on-surface text-sm">
        {t('keepTitle')}
      </h3>
      <p className="py-1 text-on-surface-variant text-xs">{t('keepHint')}</p>
      <ul>
        {sharees.map((s) => {
          const outcome = added.has(s.email) ? 'already_shared' : outcomes[s.email];
          const reason = outcome ? OUTCOME_KEY[outcome] : undefined;
          return (
            <li key={s.email} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-on-surface text-sm">{s.email}</span>
                {reason && (
                  <span className="block truncate text-on-surface-variant text-xs">
                    {t(reason)}
                  </span>
                )}
              </span>
              {!added.has(s.email) && onShare && (
                <button
                  type="button"
                  className={linkButton}
                  disabled={busy}
                  aria-label={t('keepShareWith', { email: s.email })}
                  onClick={() => void share([s.email])}
                >
                  {t('keepShare')}
                </button>
              )}
              {onForget && (
                <button
                  type="button"
                  className="rounded px-2 py-1 text-on-surface-variant text-xs hover:bg-(--surface-hover)"
                  aria-label={t('keepForget', { email: s.email })}
                  onClick={() => onForget(s.email)}
                >
                  {t('keepForgetShort')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex justify-end gap-1 pt-1">
        {onForget && (
          <button type="button" className={linkButton} onClick={() => onForget()}>
            {t('keepForgetAll')}
          </button>
        )}
        {onShare && pending.length > 0 && (
          <button type="button" className={linkButton} disabled={busy} onClick={() => void share()}>
            {t('keepShareAll')}
          </button>
        )}
      </div>
    </section>
  );
}

/** The dialog wired to a persisted note's collaborator mutations. */
export function NoteShareDialog({
  note,
  open,
  onOpenChange,
  onLeft,
}: {
  note: FullNote;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** I took myself off the note. */
  onLeft?: () => void;
}) {
  const m = useCollaboratorMutations();
  return (
    <ShareDialog
      open={open}
      onOpenChange={onOpenChange}
      collaborators={note.collaborators}
      isOwner={note.role === 'owner'}
      mayShare={canEditContent(note)}
      noteId={note.id}
      keepSharees={note.keepSharees ?? []}
      onShareKeepSharees={(emails) =>
        m.shareKeepSharees.mutateAsync({ noteId: note.id, ...(emails ? { emails } : {}) })
      }
      onForgetKeepSharees={(email) =>
        m.forgetKeepSharees.mutate({ noteId: note.id, ...(email ? { email } : {}) })
      }
      inviting={m.invite.isPending}
      onInvite={(emails, role) => m.invite.mutate({ noteId: note.id, emails, role })}
      onRole={(userId, role) => m.setRole.mutate({ noteId: note.id, userId, role })}
      onRemove={(userId) =>
        m.remove.mutate({
          noteId: note.id,
          userId,
          onLeft: () => {
            onOpenChange(false);
            onLeft?.();
          },
        })
      }
    />
  );
}
