import { Dialog } from '@base-ui/react/dialog';
import cloudOffSvg from '@material-symbols/svg-700/outlined/cloud_off.svg?raw';
import type {
  Collaborator,
  FullNote,
  InviteRole,
  KeepSharee,
  KeepShareeOutcome,
  ShareKeepShareesResult,
} from '@openkeep/shared';
import { LIMITS, zShareEmail } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkSvg from '../../assets/icons/check-18.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import personAddSvg from '../../assets/icons/person-add-filled.svg?raw';
import personDiscSvg from '../../assets/icons/person-disc.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useIsOnline } from '../../hooks/use-online.js';
import { useSharingOff } from '../../hooks/use-sharing-off.js';
import { isInvited } from '../../lib/drafts.js';
import { moreBelowShadow, watchMoreBelow } from '../../lib/more-below.js';
import { noteKey } from '../../lib/note-keys.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { sessionQuery } from '../../lib/queries.js';
import { announce } from '../../stores/announcer.js';
import { Icon } from '../Icon.js';
import { LiveAnnouncer } from '../LiveAnnouncer.js';
import { Select } from '../Select.js';
import { dialogButtonClass } from '../text-button.js';
import { ConfirmDialog } from './ConfirmDialog.js';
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

/**
 * Keep's 40px avatar: the initial on a disc inside a 2px white ring, or a
 * silhouette for someone only lined up, whose account is not known yet.
 */
function CollabAvatar({ name }: { name?: string }) {
  return (
    <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border-2 border-white shadow-(--k-collab-avatar-shadow)">
      {name ? (
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-medium text-[16px] text-on-primary">
          {name.charAt(0).toUpperCase()}
        </span>
      ) : (
        <Icon svg={personDiscSvg} size={36} />
      )}
    </span>
  );
}

/** Keep shares a note among so many people, its owner included. */
const PEOPLE_MAX = LIMITS.collaboratorsPerNoteMax + 1;
/** How long Keep leaves what is wrong with an address under the field. */
const PROBLEM_MS = 5_000;

/** The people lined up to join the note (addresses) and to leave it (user ids). */
interface Changes {
  added: string[];
  removed: string[];
}

/**
 * Why nothing can be shared at the moment, if so: the page has no connection,
 * or sharing is turned off in Settings.
 */
function useCannotShare(): string | null {
  const { t } = useTranslation('sharing');
  const online = useIsOnline();
  const sharing = useSharingOff();
  if (!online) return t('cannotShareOffline');
  return sharing.off ? t('sharingOff') : null;
}

/** That reason, next to the dialog's answers. */
function CannotShare({ why }: { why: string | null }) {
  const online = useIsOnline();
  if (!why) return null;
  return (
    <span
      role="status"
      className="mr-[15px] flex min-w-0 items-center gap-[5px] font-sans text-(--k-collab-name) text-[11px] italic"
    >
      {!online && <Icon svg={cloudOffSvg} size={19} />}
      {why}
    </span>
  );
}

/** Keep's 24px icon button: the × of a person and the check of the field. */
const rowButtonClass =
  'flex h-[26px] w-[26px] pointer-coarse:h-10 pointer-coarse:w-10 flex-none items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame) focus-visible:opacity-87';

/**
 * Keep's Collaborators dialog: the people on the note, then a field to add
 * more. Nothing is sent until Save — Enter, a comma or the check only line a
 * person up — and Cancel drops every change. From the editor it takes the
 * editor's place. (Its rules: keep.google.com's script, 2026-12-22.)
 */
function KeepShareDialog({
  open,
  onOpenChange,
  collaborators,
  mayShare,
  subtitle,
  onInvite,
  onRemove,
  top,
}: ShareDialogProps) {
  const { t } = useTranslation('sharing');
  const { data: session } = useQuery(sessionQuery);
  const myId = session?.user.id;
  const cannotShare = useCannotShare();
  const [email, setEmail] = useState('');
  const [{ added, removed }, setChanges] = useState<Changes>({ added: [], removed: [] });
  /** What is wrong with the typed address; a new object every time it is said. */
  const [problem, setProblem] = useState<{ text: string } | null>(null);
  /** The same, as the answer to a Save that needs the address right. */
  const [refused, setRefused] = useState<string | null>(null);
  const [question, setQuestion] = useState<'discard' | 'leave' | null>(null);
  const [ownTop, setOwnTop] = useState<number | null>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Every opening starts from the note as it is.
  useEffect(() => {
    if (!open) return;
    setEmail('');
    setChanges({ added: [], removed: [] });
    setProblem(null);
    setQuestion(null);
  }, [open]);
  useEffect(() => {
    if (!problem) return;
    const timer = setTimeout(() => setProblem(null), PROBLEM_MS);
    return () => clearTimeout(timer);
  }, [problem]);
  // The field is the last row: whoever joins must not push it out of sight.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller && added.length > 0) scroller.scrollTop = scroller.scrollHeight;
  }, [added.length]);

  // Off the editor, Keep sets it 27.5% of the way down the height it leaves
  // free, as it does the editor.
  const place = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || top !== undefined) return;
      const measure = () => {
        const free = window.innerHeight - node.offsetHeight - 32;
        setOwnTop(Math.max(16, free * 0.275 + 16));
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    },
    [top],
  );
  const attachScroller = useCallback((node: HTMLDivElement | null) => {
    scrollerRef.current = node;
    return node ? watchMoreBelow(node, setMoreBelow) : undefined;
  }, []);

  const people = collaborators.filter((c) => !removed.includes(c.userId));

  /** What the typed address does to the list, or what is wrong with it. */
  const withTyped = (): { problem: string } | (Changes & { who?: string }) => {
    const address = email.trim().toLowerCase();
    if (address === '') return { added, removed };
    if (people.length + added.length >= PEOPLE_MAX) return { problem: t('tooManyPeople') };
    if (added.includes(address) || people.some((c) => c.email.toLowerCase() === address)) {
      return { problem: t('emailExists') };
    }
    if (!zShareEmail.safeParse(address).success) return { problem: t('emailInvalid') };
    const back = collaborators.find((c) => c.email.toLowerCase() === address);
    return back
      ? { added, removed: removed.filter((id) => id !== back.userId), who: back.name || address }
      : { added: [...added, address], removed, who: address };
  };

  const complain = (text: string) => {
    setProblem({ text });
    announce(text);
    inputRef.current?.select();
  };
  const add = () => {
    const next = withTyped();
    if ('problem' in next) return complain(next.problem);
    setProblem(null);
    if (!next.who) return;
    setChanges({ added: next.added, removed: next.removed });
    setEmail('');
    announce(t('personAdded', { who: next.who }));
    inputRef.current?.focus();
  };
  const drop = (who: string, change: Partial<Changes>) => {
    setChanges({ added, removed, ...change });
    announce(t('personRemoved', { who }));
    inputRef.current?.focus();
  };

  const send = (changes: Changes) => {
    if (changes.added.length > 0) onInvite(changes.added, 'collaborator');
    for (const userId of changes.removed) onRemove(userId);
    onOpenChange(false);
  };
  const save = () => {
    if (cannotShare) return;
    const next = withTyped();
    if ('problem' in next) {
      complain(next.problem);
      setRefused(next.problem);
    } else if (myId && next.removed.includes(myId)) setQuestion('leave');
    else send(next);
  };
  const leave = () => {
    const next = withTyped();
    if (!('problem' in next)) send(next);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next, details) => {
        const away = details.reason === 'escape-key' || details.reason === 'outside-press';
        if (!next && away && (added.length > 0 || removed.length > 0)) {
          details.cancel();
          setQuestion('discard');
        } else onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        {/* The editor's own scrim is there already, but a click beside the
            dialog has to reach this one. */}
        <Dialog.Backdrop
          forceRender
          className={`fixed inset-0 z-50 ${top === undefined ? 'bg-(--k-editor-scrim)' : ''}`}
        />
        <Dialog.Popup
          ref={place}
          initialFocus={mayShare ? inputRef : undefined}
          className="fixed left-[max(16px,calc(50%-300px))] z-50 max-h-[calc(100vh-32px)] w-[min(600px,calc(100%-32px))] overflow-y-auto rounded-lg bg-(--k-collab-bg) shadow-(--elevation-3) outline-none"
          style={{ top: top ?? ownTop ?? '27.5%' }}
          onKeyDown={(e) => {
            const key = noteKey(e.nativeEvent);
            // Ctrl+Enter ends it with a Save; a question over it has keys of its own.
            if (e.key === 'Escape' || (key !== 'close' && key !== 'save')) return;
            if (!e.currentTarget.contains(e.target as Node)) return;
            e.preventDefault();
            e.stopPropagation();
            save();
          }}
        >
          <LiveAnnouncer inDialog />
          <div className="px-[15px] pt-[15px]">
            <Dialog.Title className="border-(--k-collab-rule) border-b pb-[14px] font-medium font-sans text-(--k-collab-name) text-[18px] leading-[21px]">
              {t('title')}
            </Dialog.Title>
            {subtitle && (
              <p className="pt-2 font-sans text-(--k-collab-email) text-[13px]">{subtitle}</p>
            )}
            {/* 123px is all the rest of the dialog, with 16px left under it. */}
            <div
              ref={attachScroller}
              className="min-h-[150px] overflow-y-auto"
              style={{ maxHeight: `min(400px, calc(100vh - ${(top ?? 16) + 123}px))` }}
            >
              <ul className="py-[10px]">
                {people.map((c) => (
                  <li key={c.userId} className="flex h-[50px] items-center p-[5px]">
                    <CollabAvatar name={isInvited(c.userId) ? undefined : c.name || c.email} />
                    <span className="mx-[13px] min-w-0 flex-1 font-sans text-[13px] leading-[15px]">
                      <span className="block truncate text-(--k-collab-name)">
                        <span className="font-bold">{c.name || c.email}</span>
                        {/* Keep writes "(Owner)" in italics. */}
                        {c.role === 'owner' && (
                          <span className="ml-[5px] italic">({t('ownerBadge')})</span>
                        )}
                      </span>
                      {c.name && c.name !== c.email && (
                        <span className="block truncate text-(--k-collab-email)">{c.email}</span>
                      )}
                    </span>
                    {c.role !== 'owner' && (mayShare || c.userId === myId) && (
                      <RowButton
                        svg={closeSvg}
                        size={18}
                        label={t('deletePerson', { who: c.email })}
                        onClick={() => drop(c.name || c.email, { removed: [...removed, c.userId] })}
                      />
                    )}
                  </li>
                ))}
                {added.map((address) => (
                  <li key={address} className="flex h-[50px] items-center p-[5px]">
                    <CollabAvatar />
                    <span className="mx-[13px] min-w-0 flex-1 truncate font-bold font-sans text-(--k-collab-name) text-[13px] leading-[15px]">
                      {address}
                    </span>
                    <RowButton
                      svg={closeSvg}
                      size={18}
                      label={t('deletePerson', { who: address })}
                      onClick={() => drop(address, { added: added.filter((a) => a !== address) })}
                    />
                  </li>
                ))}
                {mayShare && (
                  <li className="relative flex h-[50px] items-center p-[5px]">
                    <span className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-(--k-collab-ring) text-(--k-collab-add-icon)">
                      <Icon svg={personAddSvg} size={20} />
                    </span>
                    <input
                      ref={inputRef}
                      type="text"
                      inputMode="email"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={320}
                      value={email}
                      placeholder={t('emailPlaceholder')}
                      aria-label={t('emailPlaceholder')}
                      aria-invalid={problem !== null}
                      aria-describedby={problem ? 'share-problem' : undefined}
                      className="mx-[13px] h-[26px] min-w-0 flex-1 border-transparent border-b bg-transparent font-sans text-(--k-collab-name) text-[13px] outline-none placeholder:text-(--k-collab-placeholder)"
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => {
                        const plain = !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing;
                        if (!plain || (e.key !== 'Enter' && e.key !== ',')) return;
                        e.preventDefault();
                        add();
                      }}
                    />
                    {email !== '' && (
                      <RowButton
                        svg={checkSvg}
                        size={16}
                        label={t('addCollaborator')}
                        onClick={add}
                      />
                    )}
                    {problem && (
                      <span
                        id="share-problem"
                        className="absolute top-[40px] left-[58px] font-sans text-(--k-field-problem) text-[13px] italic leading-[15px]"
                      >
                        {problem.text}
                      </span>
                    )}
                  </li>
                )}
              </ul>
            </div>
          </div>
          <div
            className={`flex min-h-14 items-center justify-end bg-(--k-collab-footer) px-[15px] py-[10px] ${moreBelowShadow(moreBelow)}`}
          >
            <CannotShare why={cannotShare} />
            <Dialog.Close className={`${dialogButtonClass} mr-4`}>
              {t('common:cancel')}
            </Dialog.Close>
            <button
              type="button"
              aria-disabled={cannotShare !== null || undefined}
              className={`${dialogButtonClass} aria-disabled:cursor-not-allowed aria-disabled:bg-transparent! aria-disabled:opacity-60`}
              onClick={save}
            >
              {t('common:save')}
            </button>
          </div>
          <ConfirmDialog
            open={question === 'discard'}
            onOpenChange={() => setQuestion(null)}
            text={t('discardChanges')}
            confirmLabel={t('common:discard')}
            onConfirm={() => onOpenChange(false)}
          />
          <ConfirmDialog
            open={question === 'leave'}
            onOpenChange={() => setQuestion(null)}
            text={t('notes:deleteTheirs', { count: 1 })}
            confirmLabel={t('common:ok')}
            onConfirm={leave}
          />
          <ConfirmDialog
            open={refused !== null}
            onOpenChange={() => setRefused(null)}
            text={refused ?? ''}
            confirmLabel={t('common:ok')}
            cancelLabel={null}
            onConfirm={() => {}}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function RowButton({
  svg,
  size,
  label,
  onClick,
}: {
  svg: string;
  size: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      className={rowButtonClass}
      onClick={onClick}
    >
      <Icon svg={svg} size={size} />
    </button>
  );
}

/** The immediate dialog of OpenKeep extras: invites, roles and the public link at once. */
function ExtrasShareDialog({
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
                {c.role !== 'owner' && (mayShare || c.userId === myId) && (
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
      mayShare={canEditContent(note)}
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
