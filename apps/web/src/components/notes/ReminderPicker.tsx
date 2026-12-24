import type { FullNote, SetReminder } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import clockSvg from '../../assets/icons/clock.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useGoogleIntegration } from '../../hooks/use-google.js';
import { requestPushPermission } from '../../hooks/use-push.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { formatClockTime, formatWeekdayTime } from '../../lib/dates.js';
import { settingsQuery } from '../../lib/queries.js';
import { browserTimezone, fillForm, putCustom, toReminder } from '../../lib/reminder-form.js';
import type { ReminderDraft } from '../../lib/reminder-state.js';
import { type DayTimes, menuMoments } from '../../lib/reminder-time.js';
import { type Option, OptionList } from './ReminderFields.js';
import { ReminderPick } from './ReminderPick.js';
import { ReminderRepeat } from './ReminderRepeat.js';

interface ReminderPickerProps {
  reminder: ReminderDraft | null;
  onApply: (body: SetReminder) => void;
  onDone: () => void;
  /** Adds "Delete reminder" to the menu, which Keep's does not have. */
  onDelete?: () => void;
}

/**
 * Keep's reminder box (MATRIX REM-01, REM-05, REM-06): a menu of three moments,
 * "Pick date & time" and the view of a custom repeat. A note that already has a
 * reminder starts at the second one, filled with it, from the bell as from the
 * chip (keep.google.com, 2026-12-23). What was filled in lasts while the box is
 * open, whichever view is on. Controlled, so the composer can hold a reminder
 * before its note exists.
 */
export function ReminderPicker({ reminder, onApply, onDone, onDelete }: ReminderPickerProps) {
  const { data: settings } = useQuery(settingsQuery);
  const times: DayTimes = {
    morning: settings?.reminderMorning ?? '08:00',
    afternoon: settings?.reminderAfternoon ?? '13:00',
    evening: settings?.reminderEvening ?? '18:00',
  };
  const [view, setView] = useState<'menu' | 'pick' | 'repeat'>(reminder ? 'pick' : 'menu');
  const [form, setForm] = useState(() => fillForm(reminder, new Date(), times));
  const apply = (body: SetReminder) => {
    void requestPushPermission();
    onApply(body);
    onDone();
  };

  if (view === 'menu') {
    return (
      <ReminderMenu
        times={times}
        onMoment={(moment) =>
          apply({
            remindAt: moment.toISOString(),
            allDay: false,
            rrule: null,
            timezone: browserTimezone(),
          })
        }
        onPick={() => setView('pick')}
        onDelete={
          onDelete &&
          (() => {
            onDelete();
            onDone();
          })
        }
      />
    );
  }
  if (view === 'repeat') {
    return (
      <ReminderRepeat
        repeat={form.custom}
        day={form.day}
        onChange={(change) => setForm((f) => putCustom(f, { ...f.custom, ...change }))}
        onDone={() => setView('pick')}
      />
    );
  }
  return (
    <ReminderPick
      form={form}
      times={times}
      onChange={setForm}
      onBack={() => setView('menu')}
      onRepeat={() => {
        setForm((f) => putCustom(f, f.custom));
        setView('repeat');
      }}
      onSave={() => apply(toReminder(form))}
    />
  );
}

/**
 * Keep's reminder menu, measured on keep.google.com: a 302px square box with
 * "Remind me later", a line about where reminders live, then 35px rows (later
 * today while the evening is still ahead, tomorrow, next week, and "Pick date &
 * time"), Roboto 13 with the time set to the right.
 */
function ReminderMenu({
  times,
  onMoment,
  onPick,
  onDelete,
}: {
  times: DayTimes;
  onMoment: (moment: Date) => void;
  onPick: () => void;
  onDelete?: () => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  // Keep's own line when reminders also go to Google Tasks.
  const { integration: google } = useGoogleIntegration();
  const { laterToday, tomorrow, nextWeek } = menuMoments(new Date(), times);
  // Keep: "6:00 PM" (no leading zero, U+202F before PM), "seg., 08:00".
  const moment = (
    key: 'laterToday' | 'tomorrow' | 'nextWeek',
    date: Date,
    format = formatClockTime,
  ): Option => ({
    key,
    label: t(key),
    detail: format(date.toISOString(), i18n.language),
    onPick: () => onMoment(date),
  });
  const options: Option[] = [
    ...(laterToday ? [moment('laterToday', laterToday)] : []),
    moment('tomorrow', tomorrow),
    moment('nextWeek', nextWeek, formatWeekdayTime),
    { key: 'pickDateTime', label: t('pickDateTime'), icon: clockSvg, onPick },
    ...(onDelete ? [{ key: 'deleteReminder', label: t('deleteReminder'), onPick: onDelete }] : []),
  ];

  return (
    <OptionList
      label={t('remindLater')}
      focused
      options={options}
      className="w-[302px] border opacity-[0.999] border-(--k-reminder-border) text-left font-sans text-(--k-reminder-title) text-[13px] leading-[normal] shadow-(--k-menu-shadow) max-md:w-full"
      rowClass="my-[5px] px-[15px] py-[10px]"
      detailClass="text-(--k-reminder-time)"
    >
      <div className="p-[15px] text-[14px] leading-4">{t('remindLater')}</div>
      <div className="px-[15px] pb-[15px] opacity-90">
        {google?.tasksSync ? t('savedInGoogleTasks') : t('savedHere')}
      </div>
    </OptionList>
  );
}

/** The picker of a saved note's reminder. */
export function NoteReminderPicker({ note, onDone }: { note: FullNote; onDone: () => void }) {
  const extras = useExtras();
  const m = useReminderMutations();
  return (
    <ReminderPicker
      reminder={note.reminder}
      onApply={(body) => m.set.mutate({ noteId: note.id, body })}
      onDelete={extras && note.reminder ? () => m.remove.mutate(note.id) : undefined}
      onDone={onDone}
    />
  );
}
