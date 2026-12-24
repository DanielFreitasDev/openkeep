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
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import personAddSvg from '../../assets/icons/person-add-filled.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { sessionQuery } from '../../lib/queries.js';
import { Icon } from '../Icon.js';
import { Select } from '../Select.js';
import { PublicLinkSection } from './PublicLinkSection.js';

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collaborators: Collaborator[];
  isOwner: boolean;
  inviting?: boolean;
  /** Line under the title — the bulk path says how many notes it will share. */
  subtitle?: string;
  /** Absent on the bulk path, where there is no single note to link to. */
  noteId?: string;
  onInvite: (email: string, role: InviteRole) => void;
  onRemove: (userId: string) => void;
  /** Absent on the bulk path: permission is per membership, per note. */
  onRole?: (userId: string, role: InviteRole) => void;
  /**
   * Opened from the editor: the dialog takes the editor's place, at its top,
   * over its scrim (Keep).
   */
  top?: number;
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
 * Keep's Collaborators dialog; with OpenKeep extras, the immediate version
 * that adds permission levels and a public link.
 * Controlled, so the composer can collect collaborators before the note exists.
 */
export function ShareDialog(props: ShareDialogProps) {
  const extras = useExtras();
  return extras ? <ExtrasShareDialog {...props} /> : <KeepShareDialog {...props} />;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Keep's 40px avatar: the initial on a disc inside a 2px ring of the dialog's paper. */
function CollabAvatar({ name }: { name: string }) {
  return (
    <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border-(--k-collab-bg) border-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-medium text-[16px] text-on-primary">
        {name.charAt(0).toUpperCase()}
      </span>
    </span>
  );
}

/**
 * Keep's Collaborators dialog: the people on the note, then a field to add
 * more. Nothing is sent until Save — Enter only lines a person up — and
 * Cancel drops every change. From the editor it takes the editor's place.
 */
function KeepShareDialog({
  open,
  onOpenChange,
  collaborators,
  isOwner,
  subtitle,
  onInvite,
  onRemove,
  top,
}: ShareDialogProps) {
  const { t } = useTranslation('sharing');
  const { data: session } = useQuery(sessionQuery);
  const myId = session?.user.id;
  const [email, setEmail] = useState('');
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [ownTop, setOwnTop] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  // Every opening starts from the note as it is.
  useEffect(() => {
    if (!open) return;
    setEmail('');
    setAdded([]);
    setRemoved([]);
  }, [open]);
  useEffect(() => () => observer.current?.disconnect(), []);

  // Off the editor, Keep sets it 27.5% of the way down the height it leaves
  // free, as it does the editor.
  const place = (node: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!node || top !== undefined) return;
    const measure = () => {
      const free = window.innerHeight - node.offsetHeight - 32;
      setOwnTop(Math.max(16, free * 0.275 + 16));
    };
    measure();
    observer.current = new ResizeObserver(measure);
    observer.current.observe(node);
  };

  const known = new Set(collaborators.map((c) => c.email.toLowerCase()));
  const lineUp = (value: string): boolean => {
    const next = value.trim();
    if (!EMAIL.test(next)) return false;
    const key = next.toLowerCase();
    if (!known.has(key) && !added.some((a) => a.toLowerCase() === key)) {
      setAdded((list) => [...list, next]);
    }
    return true;
  };

  const save = () => {
    const typed = email.trim();
    const pending = EMAIL.test(typed) && !added.includes(typed) ? [typed] : [];
    for (const address of [...added, ...pending]) onInvite(address, 'collaborator');
    for (const userId of removed) onRemove(userId);
    onOpenChange(false);
  };

  const people = collaborators.filter((c) => !removed.includes(c.userId));
  const rowButton =
    'flex h-10 w-10 flex-none items-center justify-center rounded-full text-(--k-collab-email) outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)';
  const footerButton =
    'h-9 rounded px-6 font-display font-medium text-(--k-collab-button) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {top === undefined && (
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-editor-scrim)" />
        )}
        <Dialog.Popup
          ref={place}
          className="fixed left-[max(16px,calc(50%-300px))] z-50 flex max-h-[calc(100vh-32px)] w-[min(600px,calc(100%-32px))] flex-col overflow-hidden rounded-lg bg-(--k-collab-bg) shadow-(--elevation-3) outline-none"
          style={{ top: top ?? ownTop ?? '27.5%' }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-[15px] pt-[15px]">
            <Dialog.Title className="border-(--k-collab-rule) border-b pb-[14px] font-medium font-sans text-(--k-collab-name) text-[18px] leading-[21px]">
              {t('title')}
            </Dialog.Title>
            {subtitle && (
              <p className="pt-2 font-sans text-(--k-collab-email) text-[13px]">{subtitle}</p>
            )}
            <ul className="pt-[10px] pb-[40px]">
              {people.map((c) => (
                <li key={c.userId} className="flex h-[50px] items-center p-[5px]">
                  <CollabAvatar name={c.name || c.email} />
                  <span className="mx-[13px] min-w-0 flex-1 font-sans text-[13px] leading-[15px]">
                    <span className="block truncate text-(--k-collab-name)">
                      <span className="font-bold">{c.name || c.email}</span>
                      {c.role === 'owner' ? (
                        // Keep writes "(Owner)" in italics.
                        <span className="ml-[5px] italic">({t('ownerBadge')})</span>
                      ) : c.userId === myId ? (
                        <span className="ml-[5px]">({t('you')})</span>
                      ) : null}
                    </span>
                    <span className="block truncate text-(--k-collab-email)">{c.email}</span>
                  </span>
                  {c.role !== 'owner' && (isOwner || c.userId === myId) && (
                    <button
                      type="button"
                      aria-label={c.userId === myId ? t('leave') : t('remove')}
                      data-tooltip={c.userId === myId ? t('leave') : t('remove')}
                      className={rowButton}
                      onClick={() => setRemoved((list) => [...list, c.userId])}
                    >
                      <Icon svg={closeSvg} size={18} />
                    </button>
                  )}
                </li>
              ))}
              {added.map((address) => (
                <li key={address} className="flex h-[50px] items-center p-[5px]">
                  <CollabAvatar name={address} />
                  <span className="mx-[13px] min-w-0 flex-1 truncate font-bold font-sans text-(--k-collab-name) text-[13px] leading-[15px]">
                    {address}
                  </span>
                  <button
                    type="button"
                    aria-label={t('remove')}
                    data-tooltip={t('remove')}
                    className={rowButton}
                    onClick={() => setAdded((list) => list.filter((a) => a !== address))}
                  >
                    <Icon svg={closeSvg} size={18} />
                  </button>
                </li>
              ))}
              {isOwner && (
                <li className="flex h-[50px] items-center p-[5px]">
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-(--k-collab-ring) text-(--k-collab-add-icon)">
                    <Icon svg={personAddSvg} size={20} />
                  </span>
                  <input
                    type="email"
                    value={email}
                    placeholder={t('emailPlaceholder')}
                    aria-label={t('emailPlaceholder')}
                    className="mx-[13px] h-[26px] min-w-0 flex-1 border-transparent border-b bg-transparent font-sans text-(--k-collab-name) text-[13px] outline-none placeholder:text-(--k-collab-placeholder)"
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      if (lineUp(email)) setEmail('');
                    }}
                  />
                </li>
              )}
            </ul>
          </div>
          <div className="flex h-14 flex-none items-center justify-end bg-(--k-collab-footer) px-[15px] py-[10px]">
            <Dialog.Close className={`${footerButton} mr-4`}>{t('common:cancel')}</Dialog.Close>
            <button type="button" className={footerButton} onClick={save}>
              {t('common:save')}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The immediate dialog of OpenKeep extras: invites, roles and the public link at once. */
function ExtrasShareDialog({
  open,
  onOpenChange,
  collaborators,
  isOwner,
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
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('collaborator');
  const myId = session?.user.id;

  const roleOptions = ROLES.map((r) => ({ value: r, label: t(`role_${r}`) }));

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--scrim)" />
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
                {c.role !== 'owner' && (isOwner || c.userId === myId) && (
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

            {isOwner && (
              <form
                className="mt-2 flex items-center gap-2 px-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (email.trim()) {
                    onInvite(email.trim(), role);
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
                  disabled={inviting || email.trim() === ''}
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

          <div className="flex justify-end px-4 pb-4">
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
  top,
}: {
  note: FullNote;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** I took myself off the note. */
  onLeft?: () => void;
  top?: number;
}) {
  const m = useCollaboratorMutations();
  return (
    <ShareDialog
      open={open}
      onOpenChange={onOpenChange}
      collaborators={note.collaborators}
      isOwner={note.role === 'owner'}
      noteId={note.id}
      top={top}
      keepSharees={note.keepSharees ?? []}
      onShareKeepSharees={(emails) =>
        m.shareKeepSharees.mutateAsync({ noteId: note.id, ...(emails ? { emails } : {}) })
      }
      onForgetKeepSharees={(email) =>
        m.forgetKeepSharees.mutate({ noteId: note.id, ...(email ? { email } : {}) })
      }
      inviting={m.invite.isPending}
      onInvite={(email, role) => m.invite.mutate({ noteId: note.id, email, role })}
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
