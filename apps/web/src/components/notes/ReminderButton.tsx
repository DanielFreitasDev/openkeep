import { Popover } from '@base-ui/react/popover';
import type { FullNote } from '@openkeep/shared';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addAlertSvg from '../../assets/icons/add-alert.svg?raw';
import doneSvg from '../../assets/icons/done.svg?raw';
import { usePast } from '../../hooks/use-past.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { passesAt } from '../../lib/reminder-state.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';
import { PanelUnderButton } from '../UnderButton.js';
import { NoteReminderPicker } from './ReminderPicker.js';

/** The bell in the toolbar of a card, of an open note and of the composer. */
export function ReminderButton({
  className,
  picker,
}: {
  className: string;
  /** What it opens, given how to close it. */
  picker: (close: () => void) => ReactNode;
}) {
  const { t } = useTranslation('reminders');
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={buttonRef}
        aria-label={t('addReminder')}
        data-tooltip={t('addReminder')}
        className={className}
        style={{ width: 34, height: 34 }}
      >
        <Icon svg={addAlertSvg} size={18} />
      </Popover.Trigger>
      <Popover.Portal>
        <PanelUnderButton button={buttonRef} kind="reminder">
          {/* In the composer a click in here is no click away from it. */}
          <Popover.Popup
            data-composer-popover=""
            aria-label={t('remindLater')}
            className="outline-none"
          >
            {picker(() => setOpen(false))}
          </Popover.Popup>
        </PanelUnderButton>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The bell of a card. On the Reminders page Keep has a ✓ in its place, "Mark
 * as done", once the note's reminder has gone by (MATRIX REM-09).
 */
export function CardReminderButton({
  note,
  onRemindersPage,
  className,
}: {
  note: FullNote;
  onRemindersPage: boolean;
  className: string;
}) {
  const { t } = useTranslation('reminders');
  const { complete } = useReminderMutations();
  const { reminder } = note;
  const sent = usePast(reminder && !reminder.completedAt ? passesAt(reminder) : null);
  if (onRemindersPage && sent) {
    return (
      <IconButton
        svg={doneSvg}
        label={t('markDone')}
        size={34}
        iconSize={18}
        bare
        className={className}
        onClick={() => complete.mutate(note.id)}
      />
    );
  }
  return (
    <ReminderButton
      className={className}
      picker={(close) => <NoteReminderPicker note={note} onDone={close} />}
    />
  );
}
