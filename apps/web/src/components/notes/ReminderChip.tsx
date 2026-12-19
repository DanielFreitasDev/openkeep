import { Popover } from '@base-ui/react/popover';
import taskSvg from '@material-symbols/svg-700/outlined/task_alt.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { htmlToPlainText } from '@openkeep/shared';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close-18.svg?raw';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { formatReminderTime } from '../../lib/dates.js';
import { Icon } from '../Icon.js';
import { NoteReminderPicker } from './ReminderPicker.js';

/** What the chip renders — a draft (composer) reminder has no note yet. */
export interface ReminderChipValue {
  remindAt: string;
  rrule?: string | null;
  snoozedUntil?: string | null;
  done?: boolean;
}

/**
 * Keep's reminder chip (REM-02, measured on keep.google.com 2026-12-19): a
 * button named "Task set for <when>" showing "<when>" after a task icon, with
 * an × on hover named "Delete task for <the note's title or text>". Clicking
 * it opens "Pick date & time" straight away, filled with the reminder's
 * values — that is how a reminder is edited; the back arrow reaches the menu.
 */
export function ReminderChip({
  reminder,
  picker,
  onDelete,
  noteText = '',
}: {
  reminder: ReminderChipValue | null;
  picker: (close: () => void) => ReactNode;
  onDelete: () => void;
  /** The note's title or first words, for the ×'s name. */
  noteText?: string;
}) {
  const { t, i18n } = useTranslation('reminders');
  const [open, setOpen] = useState(false);
  if (!reminder) return null;
  const effective = reminder.snoozedUntil ?? reminder.remindAt;
  const when = formatReminderTime(effective, i18n.language, t('tomorrow'));
  const deleteLabel = noteText ? t('deleteTaskFor', { title: noteText }) : t('deleteTask');

  return (
    <div className="px-3 pb-1.5">
      <Popover.Root open={open} onOpenChange={setOpen}>
        <div
          className={`group/chip relative inline-flex h-6 max-w-full items-center rounded-full bg-(--surface-hover) font-medium text-[0.6875rem] text-on-surface-variant hover:shadow-(--elevation-2) ${
            reminder.done ? 'line-through' : ''
          }`}
        >
          <Popover.Trigger
            aria-label={t('taskSetFor', { when })}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-6 min-w-0 items-center gap-1 rounded-full py-0 pr-6 pl-2 outline-none focus-visible:ring-2 focus-visible:ring-(--primary)"
          >
            <Icon svg={taskSvg} size={14} className="flex-none text-primary" />
            <span className="truncate">{when}</span>
          </Popover.Trigger>
          <button
            type="button"
            aria-label={deleteLabel}
            data-tooltip={deleteLabel}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="absolute top-0.5 right-0.5 flex h-5 w-5 items-center justify-center rounded-full opacity-0 outline-none hover:bg-(--k-hover-strong) focus-visible:opacity-100 group-hover/chip:opacity-100 no-hover:opacity-100"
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
    </div>
  );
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
export function NoteReminderChip({ note }: { note: FullNote }) {
  const m = useReminderMutations();
  return (
    <ReminderChip
      reminder={note.reminder}
      noteText={noteNameForTask(note)}
      onDelete={() => m.remove.mutate(note.id)}
      picker={(close) => <NoteReminderPicker note={note} onDone={close} initialView="pick" />}
    />
  );
}
