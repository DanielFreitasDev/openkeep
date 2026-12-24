import { Popover } from '@base-ui/react/popover';
// Keep's task icon is Google Tasks' own art (a brand difference); Material's
// filled check circle stands in, at Keep's size, place and 54%.
import taskSvg from '@material-symbols/svg-700/outlined/check_circle-fill.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { htmlToPlainText } from '@openkeep/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import repeatSvg from '../../assets/icons/repeat.svg?raw';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { formatReminderDay, formatReminderTime } from '../../lib/dates.js';
import { Icon } from '../Icon.js';
import {
  ChipRemove,
  chipClass,
  chipFaceClass,
  chipFaceRoomClass,
  chipTextClass,
} from './ChipRow.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { NoteReminderPicker } from './ReminderPicker.js';

/** What the chip renders — a draft (composer) reminder has no note yet. */
export interface ReminderChipValue {
  remindAt: string;
  allDay?: boolean;
  timezone: string;
  rrule?: string | null;
  snoozedUntil?: string | null;
  done?: boolean;
}

/** setTimeout's longest wait; a reminder further off is not watched. */
const LONGEST_TIMEOUT = 2 ** 31 - 1;

/** Whether the moment has gone by, turning true by itself when it does. */
function usePast(iso: string | null): boolean {
  const at = iso === null ? null : Date.parse(iso);
  const [, setNow] = useState(0);
  useEffect(() => {
    if (at === null) return;
    const wait = at - Date.now();
    if (wait <= 0 || wait > LONGEST_TIMEOUT) return;
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [at]);
  return at !== null && at <= Date.now();
}

/**
 * Keep's reminder chip (REM-02, measured on keep.google.com 2026-12-19 and
 * 2026-12-22): a button named "Task set for <when>" ("Recurring task…",
 * "Completed task…") showing "<when>" after an 18px task icon at 54%, and the
 * repeat arrows after it when it recurs. One whose time has gone by is drawn at
 * 54%, a completed one struck through as well. Its × ("Delete task", named with
 * the note's title or text) asks first. Clicking the chip opens "Pick date &
 * time" straight away, filled with the reminder's values — that is how a
 * reminder is edited; the back arrow reaches the menu.
 */
export function ReminderChip({
  reminder,
  picker,
  onDelete,
  noteText = '',
  locked = false,
}: {
  reminder: ReminderChipValue | null;
  picker: (close: () => void) => ReactNode;
  onDelete: () => void;
  /** The note's title or first words, for the ×'s name. */
  noteText?: string;
  /** The Trash, and Keep offline: the pill stays as it is, opens nothing and has no × (MATRIX OFF-08). */
  locked?: boolean;
}) {
  const { t, i18n } = useTranslation('reminders');
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const effective = reminder ? (reminder.snoozedUntil ?? reminder.remindAt) : null;
  const past = usePast(effective);
  if (!reminder || !effective) return null;
  const days = { yesterday: t('yesterday'), today: t('today'), tomorrow: t('tomorrow') };
  // Put off to an hour, a reminder is no longer for the whole day.
  const when =
    reminder.allDay && !reminder.snoozedUntil
      ? formatReminderDay(effective, reminder.timezone, i18n.language, days)
      : formatReminderTime(effective, i18n.language, days);
  const name = t(
    reminder.done ? 'taskCompletedFor' : reminder.rrule ? 'taskRecurringFor' : 'taskSetFor',
    { when },
  );
  const pill = `${chipClass} ${
    reminder.done ? 'line-through opacity-54' : past ? 'opacity-54' : ''
  }`;

  const face = (
    <>
      <Icon svg={taskSvg} size={18} className="flex-none text-(--k-chip-task) opacity-54" />
      <span className={`mx-[6px] ${chipTextClass}`}>{when}</span>
      {reminder.rrule && (
        <Icon
          svg={repeatSvg}
          size={18}
          className={`flex-none text-(--k-glyph) opacity-54 ${
            // The words give up 12px so the arrows clear the ×.
            locked
              ? ''
              : 'group-hover/chip:mr-3 group-hover/chip:-ml-3 group-has-[:focus-visible]/chip:mr-3 group-has-[:focus-visible]/chip:-ml-3 no-hover:mr-3 no-hover:-ml-3'
          }`}
        />
      )}
    </>
  );
  if (locked) {
    return (
      <div data-reminder-chip="" className={pill}>
        <button
          type="button"
          aria-disabled="true"
          aria-label={name}
          onClick={(e) => e.stopPropagation()}
          className={`pointer-events-auto ${chipFaceClass} cursor-not-allowed`}
        >
          {face}
        </button>
      </div>
    );
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div data-reminder-chip="" className={pill}>
        <Popover.Trigger
          aria-label={name}
          onClick={(e) => e.stopPropagation()}
          className={`cursor-pointer ${chipFaceClass} ${chipFaceRoomClass}`}
        >
          {face}
        </Popover.Trigger>
        <ChipRemove
          label={noteText ? t('deleteTaskFor', { title: noteText }) : t('deleteTask')}
          tooltip={t('deleteTask')}
          onRemove={() => setAsking(true)}
        />
      </div>
      <Popover.Portal>
        <Popover.Positioner className="z-50" sideOffset={0} align="start">
          {/* In the composer a click in here is no click away from it. */}
          <Popover.Popup data-composer-popover="" className="outline-none">
            {picker(() => setOpen(false))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('deleteTaskTitle')}
        text={t('deleteTaskText')}
        confirmLabel={t('common:delete')}
        onConfirm={onDelete}
      />
    </Popover.Root>
  );
}

/** Keep cuts a note's text to this many characters, dots included, to name it by. */
const NAME_MAX = 25;

/**
 * The words Keep names a note by in "Delete task for …": its title, else its
 * text on one line, cut short, else what it holds ("Photo note", "Blank note").
 */
export function noteNameForTask(
  note: Pick<FullNote, 'title' | 'bodyHtml' | 'items' | 'attachments'>,
  t: (key: string) => string,
): string {
  if (note.title.trim()) return note.title;
  const text = [htmlToPlainText(note.bodyHtml), ...note.items.map((i) => i.text)]
    .join('\n')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  if (text) return text.length > NAME_MAX ? `${text.slice(0, NAME_MAX - 3)}...` : text;
  const has = (kind: string) => note.attachments.some((a) => a.kind === kind);
  return t(
    has('image')
      ? 'photoNote'
      : has('drawing')
        ? 'drawingNote'
        : has('audio')
          ? 'audioNote'
          : 'blankNote',
  );
}

/** The chip for a persisted note. */
export function NoteReminderChip({ note }: { note: FullNote }) {
  const { t } = useTranslation('reminders');
  const m = useReminderMutations();
  const offlineLocked = useOfflineLocked();
  return (
    <ReminderChip
      locked={offlineLocked || note.trashedAt !== null}
      reminder={note.reminder}
      noteText={noteNameForTask(note, t)}
      onDelete={() => m.remove.mutate(note.id)}
      picker={(close) => <NoteReminderPicker note={note} onDone={close} initialView="pick" />}
    />
  );
}
