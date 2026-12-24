import { Popover } from '@base-ui/react/popover';
// Keep's task icon is Google Tasks' own art (a brand difference); Material's
// filled check circle stands in, at Keep's size, place and 54%.
import taskSvg from '@material-symbols/svg-700/outlined/check_circle-fill.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { htmlToPlainText } from '@openkeep/shared';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close-18.svg?raw';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { formatReminderDay, formatReminderTime } from '../../lib/dates.js';
import { Icon } from '../Icon.js';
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

/**
 * Keep's reminder chip (REM-02, measured on keep.google.com 2026-12-19): a
 * button named "Task set for <when>" showing "<when>" after a task icon, with
 * an × on hover named "Delete task for <the note's title or text>" (its
 * tooltip just "Delete task"). Clicking it opens "Pick date & time" straight
 * away, filled with the reminder's values — that is how a reminder is edited;
 * the back arrow reaches the menu.
 *
 * Keep's box, on cards, in the note and in the composer alike: a 30px pill
 * (3px around a 24px button, 12px corners, 8% black) 6px under and 6px left
 * of its row's next chip; an 18px icon at 54%, the time in Google Sans 11px
 * medium. Hovering it narrows the button by 5px (the time ellipsizes) and
 * lays a 20px × over the pill's end, 2px in.
 */
export function ReminderChip({
  reminder,
  picker,
  onDelete,
  noteText = '',
  bare = false,
}: {
  reminder: ReminderChipValue | null;
  picker: (close: () => void) => ReactNode;
  onDelete: () => void;
  /** The note's title or first words, for the ×'s name. */
  noteText?: string;
  /** Just the pill, for a row the caller lays out (the editor's "Edited" row). */
  bare?: boolean;
}) {
  const { t, i18n } = useTranslation('reminders');
  const [open, setOpen] = useState(false);
  if (!reminder) return null;
  const effective = reminder.snoozedUntil ?? reminder.remindAt;
  // Put off to an hour, a reminder is no longer for the whole day.
  const when =
    reminder.allDay && !reminder.snoozedUntil
      ? formatReminderDay(effective, reminder.timezone, i18n.language, {
          yesterday: t('yesterday'),
          today: t('today'),
          tomorrow: t('tomorrow'),
        })
      : formatReminderTime(effective, i18n.language, {
          yesterday: t('yesterday'),
          today: t('today'),
          tomorrow: t('tomorrow'),
        });
  const deleteLabel = noteText ? t('deleteTaskFor', { title: noteText }) : t('deleteTask');

  const pill = (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <div
        data-reminder-chip=""
        className={`group/chip relative mt-[6px] mr-[6px] min-w-0 max-w-full rounded-[12px] bg-(--k-chip-bg) p-[3px] ${
          reminder.done ? 'line-through' : ''
        }`}
      >
        <Popover.Trigger
          aria-label={t('taskSetFor', { when })}
          onClick={(e) => e.stopPropagation()}
          // Block-level, so it fills the pill; on hover a width of 100% − 5px
          // shrinks it without growing the pill (a percentage counts as auto
          // while the pill sizes itself), which is how Keep makes room.
          className="flex h-6 cursor-pointer items-center rounded-[9px] px-[5px] py-[3px] outline-none focus-visible:ring-2 focus-visible:ring-(--primary) group-hover/chip:w-[calc(100%-5px)] group-has-[:focus-visible]/chip:w-[calc(100%-5px)] no-hover:w-[calc(100%-5px)]"
        >
          <Icon svg={taskSvg} size={18} className="flex-none text-(--k-chip-task) opacity-54" />
          <span className="mx-[6px] min-w-0 truncate border border-transparent p-px font-display font-medium text-(--k-chip-text) text-[11px] leading-5 tracking-[0.25px]">
            {when}
          </span>
        </Popover.Trigger>
        <button
          type="button"
          aria-label={deleteLabel}
          data-tooltip={t('deleteTask')}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="absolute top-[5px] right-[2px] flex h-5 w-5 items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-0 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:ring-2 focus-visible:ring-(--primary) group-hover/chip:opacity-54 group-hover/chip:hover:opacity-87 group-has-[:focus-visible]/chip:opacity-54 no-hover:opacity-54"
        >
          <Icon svg={closeSvg} size={14} />
        </button>
      </div>
      <Popover.Portal>
        <Popover.Positioner className="z-50" sideOffset={0} align="start">
          <Popover.Popup className="outline-none">{picker(() => setOpen(false))}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );

  if (bare) return pill;
  // Keep's chip row: 5px 10px around the chips (the pill's own 6px margin on top).
  return <div className="flex px-[10px] py-[5px]">{pill}</div>;
}

/** The words Keep names a note by in "Delete task for …": its title, else its text. */
export function noteNameForTask(note: Pick<FullNote, 'title' | 'bodyHtml' | 'items'>): string {
  const text =
    note.title.trim() ||
    htmlToPlainText(note.bodyHtml).trim() ||
    note.items.find((i) => i.text.trim())?.text.trim() ||
    '';
  const firstLine = text.split('\n')[0] ?? '';
  return firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine;
}

/** The chip for a persisted note. */
export function NoteReminderChip({ note, bare = false }: { note: FullNote; bare?: boolean }) {
  const m = useReminderMutations();
  return (
    <ReminderChip
      bare={bare}
      reminder={note.reminder}
      noteText={noteNameForTask(note)}
      onDelete={() => m.remove.mutate(note.id)}
      picker={(close) => <NoteReminderPicker note={note} onDone={close} initialView="pick" />}
    />
  );
}
