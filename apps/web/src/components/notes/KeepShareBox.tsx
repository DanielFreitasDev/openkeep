import type { Collaborator, FullNote } from '@openkeep/shared';
import { LIMITS, zShareEmail } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import checkSvg from '../../assets/icons/check-18.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import personAddSvg from '../../assets/icons/person-add-18.svg?raw';
import personDiscSvg from '../../assets/icons/person-disc.svg?raw';
import { useCollaboratorMutations } from '../../hooks/use-collaborator-mutations.js';
import { isInvited } from '../../lib/drafts.js';
import { moreBelowShadow, watchMoreBelow } from '../../lib/more-below.js';
import { canEditContent, canTakeOff } from '../../lib/note-permissions.js';
import { sessionQuery } from '../../lib/queries.js';
import { announce } from '../../stores/announcer.js';
import { Icon } from '../Icon.js';
import { LiveAnnouncer } from '../LiveAnnouncer.js';
import { dialogButtonClass } from '../text-button.js';
import { CannotShare, useCannotShare } from './CannotShare.js';
import { ConfirmDialog } from './ConfirmDialog.js';

/** Keep shares a note among so many people, its owner included. */
const PEOPLE_MAX = LIMITS.collaboratorsPerNoteMax + 1;
/** How long Keep leaves what is wrong with an address under the field. */
const PROBLEM_MS = 5_000;

/** The people lined up to join the note (addresses) and to leave it (user ids). */
export interface PeopleChanges {
  added: string[];
  removed: string[];
}

/** What the sheet the box lies on asks of it: its keys and its ways out are the sheet's. */
export interface ShareBoxHandle {
  /** What takes the focus as it opens: the field, or Cancel for who may only leave. */
  focusTarget: () => HTMLElement | null;
  /** "Save", unless something is to be put right, or answered, first. */
  save: (handOver?: (changes: PeopleChanges) => void) => void;
  /** Asks before changes are lost; false when there are none, and nothing to ask. */
  ask: () => boolean;
}

/**
 * Keep's Collaborators, in the place of the note they are on (an open one, or
 * the one being written): the people, then a field to add more. Nothing is
 * handed over until Save: Enter, a comma or the check only line a person up,
 * and Cancel drops every change. (Its rules: keep.google.com and its script,
 * 2026-12-22 and 2026-12-23.)
 */
export function KeepShareBox({
  ref,
  collaborators,
  mayShare,
  inDialog,
  onSave,
  onCancel,
  onLeave,
}: {
  ref: React.Ref<ShareBoxHandle>;
  collaborators: Collaborator[];
  /** I can add people and take them off: whoever edits the note, as on Keep. */
  mayShare: boolean;
  /** Over an open note, which hides the page's own live region. */
  inDialog?: boolean;
  onSave: (changes: PeopleChanges) => void;
  onCancel: () => void;
  /** They were discarded, or (handed over) take me off the note: Keep closes it too. */
  onLeave: (changes?: PeopleChanges) => void;
}) {
  const { t } = useTranslation('sharing');
  const { data: session } = useQuery(sessionQuery);
  const myId = session?.user.id;
  const cannotShare = useCannotShare();
  const titleId = useId();
  const problemId = useId();
  const [email, setEmail] = useState('');
  const [{ added, removed }, setChanges] = useState<PeopleChanges>({ added: [], removed: [] });
  /** What is wrong with the typed address; a new object every time it is said. */
  const [problem, setProblem] = useState<{ text: string } | null>(null);
  /** The same, as the answer to a Save that needs the address right. */
  const [refused, setRefused] = useState<string | null>(null);
  const [question, setQuestion] = useState<'discard' | 'leave' | null>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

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
  const attachScroller = useCallback((node: HTMLDivElement | null) => {
    scrollerRef.current = node;
    return node ? watchMoreBelow(node, setMoreBelow) : undefined;
  }, []);

  const people = collaborators.filter((c) => !removed.includes(c.userId));
  const isOwner = collaborators.some((c) => c.role === 'owner' && c.userId === myId);

  /** What the typed address does to the list, or what is wrong with it. */
  const withTyped = (): { problem: string } | (PeopleChanges & { who?: string }) => {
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
  const drop = (who: string, change: Partial<PeopleChanges>) => {
    setChanges({ added, removed, ...change });
    announce(t('personRemoved', { who }));
    inputRef.current?.focus();
  };

  const save = (handOver = onSave) => {
    if (cannotShare) return;
    const next = withTyped();
    if ('problem' in next) {
      complain(next.problem);
      setRefused(next.problem);
    } else if (myId && next.removed.includes(myId)) {
      setQuestion('leave');
    } else {
      handOver({ added: next.added, removed: next.removed });
    }
  };
  const leaveNote = () => {
    const next = withTyped();
    if (!('problem' in next)) onLeave({ added: next.added, removed: next.removed });
  };
  useImperativeHandle(ref, () => ({
    focusTarget: () => inputRef.current ?? cancelRef.current,
    save,
    ask: () => {
      if (added.length === 0 && removed.length === 0) return false;
      setQuestion('discard');
      return true;
    },
  }));

  return (
    // It lies over the sheet's own border, and past the foot of a sheet that
    // still has the note's height.
    <section
      data-people=""
      aria-labelledby={titleId}
      className="-m-px max-h-screen flex-none overflow-y-auto rounded-lg bg-(--k-collab-bg)"
    >
      {inDialog && <LiveAnnouncer inDialog />}
      <div className="px-[15px] pt-[15px]">
        <h2
          id={titleId}
          className="border-(--k-collab-rule) border-b pb-[14px] font-medium font-sans text-(--k-collab-name) text-[18px] leading-[21px]"
        >
          {t('title')}
        </h2>
        {/* Keep leaves 60px of the window under the box; 107px is all the rest of it. */}
        <div
          ref={attachScroller}
          className="max-h-[min(400px,calc(100vh-var(--sheet-top,0px)-167px))] min-h-[150px] overflow-y-auto"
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
                {canTakeOff(c, { id: myId, isOwner, mayShare }) && (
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
                  <Icon svg={personAddSvg} size={18} />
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
                  aria-describedby={problem ? problemId : undefined}
                  className="mx-[13px] h-[26px] min-w-0 flex-1 border-transparent border-b bg-transparent font-sans text-(--k-field-text) text-[13px] outline-none placeholder:text-(--k-field-hint)"
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => {
                    const plain = !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing;
                    if (!plain || (e.key !== 'Enter' && e.key !== ',')) return;
                    e.preventDefault();
                    add();
                  }}
                />
                {email !== '' && (
                  <RowButton svg={checkSvg} size={16} label={t('addCollaborator')} onClick={add} />
                )}
                {problem && (
                  <span
                    id={problemId}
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
        <button
          ref={cancelRef}
          type="button"
          className={`${dialogButtonClass} mr-4`}
          onClick={onCancel}
        >
          {t('common:cancel')}
        </button>
        <button
          type="button"
          aria-disabled={cannotShare !== null || undefined}
          className={`${dialogButtonClass} aria-disabled:cursor-not-allowed aria-disabled:bg-transparent! aria-disabled:opacity-60`}
          onClick={() => save()}
        >
          {t('common:save')}
        </button>
      </div>
      <ConfirmDialog
        open={question === 'discard'}
        onOpenChange={() => setQuestion(null)}
        text={t('discardChanges')}
        confirmLabel={t('common:discard')}
        onConfirm={() => onLeave()}
      />
      <ConfirmDialog
        open={question === 'leave'}
        onOpenChange={() => setQuestion(null)}
        text={t('notes:deleteTheirs', { count: 1 })}
        confirmLabel={t('common:ok')}
        onConfirm={leaveNote}
      />
      <ConfirmDialog
        open={refused !== null}
        onOpenChange={() => setRefused(null)}
        text={refused ?? ''}
        confirmLabel={t('common:ok')}
        cancelLabel={null}
        onConfirm={() => {}}
      />
    </section>
  );
}

/** The box of an open note, whose changes go to the server. */
export function NoteShareBox({
  ref,
  note,
  onDone,
  onLeave,
}: {
  ref: React.Ref<ShareBoxHandle>;
  note: FullNote;
  /** Back to the note. */
  onDone: () => void;
  onLeave: () => void;
}) {
  const m = useCollaboratorMutations();
  const send = ({ added, removed }: PeopleChanges) => {
    if (added.length > 0) m.invite.mutate({ noteId: note.id, emails: added });
    for (const userId of removed) m.remove.mutate({ noteId: note.id, userId });
  };
  return (
    <KeepShareBox
      ref={ref}
      inDialog
      collaborators={note.collaborators}
      mayShare={canEditContent(note)}
      onSave={(changes) => {
        send(changes);
        onDone();
      }}
      onCancel={onDone}
      onLeave={(changes) => {
        if (changes) send(changes);
        onLeave();
      }}
    />
  );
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

/** Keep's 24px icon button: the × of a person and the check of the field. */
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
      className="flex h-[26px] w-[26px] pointer-coarse:h-10 pointer-coarse:w-10 flex-none items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint)"
      onClick={onClick}
    >
      <Icon svg={svg} size={size} />
    </button>
  );
}
