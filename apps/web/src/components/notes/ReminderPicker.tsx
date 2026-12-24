import type { FullNote, SetReminder } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import arrowBackSvg from '../../assets/icons/arrow-back.svg?raw';
import dropSvg from '../../assets/icons/arrow-drop-down.svg?raw';
import clockSvg from '../../assets/icons/clock.svg?raw';
import { useGoogleIntegration } from '../../hooks/use-google.js';
import { requestPushPermission } from '../../hooks/use-push.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { formatClockTime, formatWeekdayTime, reminderDay } from '../../lib/dates.js';
import { settingsQuery } from '../../lib/queries.js';
import { Icon } from '../Icon.js';
import { Select } from '../Select.js';

const RECURRENCES: { value: string; key: string }[] = [
  { value: '', key: 'recurNone' },
  { value: 'FREQ=DAILY', key: 'recurDaily' },
  { value: 'FREQ=WEEKLY', key: 'recurWeekly' },
  { value: 'FREQ=MONTHLY', key: 'recurMonthly' },
  { value: 'FREQ=YEARLY', key: 'recurYearly' },
  { value: 'CUSTOM', key: 'recurCustom' },
];

const CUSTOM_FREQ_OPTIONS = [
  { value: 'DAILY', key: 'unitDays' },
  { value: 'WEEKLY', key: 'unitWeeks' },
  { value: 'MONTHLY', key: 'unitMonths' },
  { value: 'YEARLY', key: 'unitYears' },
] as const;

const CUSTOM_FREQS = CUSTOM_FREQ_OPTIONS.map((o) => o.value);
type CustomFreq = (typeof CUSTOM_FREQ_OPTIONS)[number]['value'];

/** When the reminder of a whole day rings, as Google Tasks does. */
const ALL_DAY_TIME = '09:00';

/** FREQ=X;INTERVAL=N ⇄ picker state (anything else edits as "custom"). */
function parseCustomRule(rule: string): { freq: CustomFreq; interval: number } | null {
  const freq = /FREQ=([A-Z]+)/.exec(rule)?.[1];
  const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1] ?? '1');
  if (!freq || !CUSTOM_FREQS.includes(freq as CustomFreq)) return null;
  return { freq: freq as CustomFreq, interval: Math.max(1, interval) };
}

function at(date: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(date);
  d.setHours(h ?? 8, m ?? 0, 0, 0);
  return d;
}

function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Keep's "next week": the coming Monday (a week on, when today is Monday). */
function nextMonday(from: Date): Date {
  const d = startOfDay(from);
  const days = (8 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + days);
  return d;
}

/** The subset of a reminder the picker needs — a draft one has no note yet. */
export interface ReminderDraft {
  remindAt: string;
  allDay?: boolean;
  timezone: string;
  rrule?: string | null;
}

interface ReminderPickerProps {
  reminder: ReminderDraft | null;
  onApply: (body: SetReminder) => void;
  onDelete: () => void;
  onDone: () => void;
  /** Keep's chip opens "Pick date & time" directly; the bell opens the menu. */
  initialView?: 'menu' | 'pick';
}

/** Keep's reminder box: square, a 1px 20% rule round it and the menu shadow. */
const boxClass =
  'border border-(--k-reminder-border) bg-(--k-menu-bg) font-sans shadow-(--k-menu-shadow) text-left';

/**
 * Keep's reminder menu, measured on keep.google.com: a 302px square box with
 * "Lembrar depois", a line about where reminders live, then 35px rows (later
 * today while it is still ahead, tomorrow, next week, and "Escolher data e
 * hora"), Roboto 13 with the time set to the right. Picking a date and time
 * swaps the box for Keep's three underlined fields — date, time, repeat —
 * and "Salvar". Controlled, so the composer can hold a reminder before the
 * note exists.
 */
export function ReminderPicker({
  reminder,
  onApply,
  onDelete,
  onDone,
  initialView = 'menu',
}: ReminderPickerProps) {
  const [view, setView] = useState<'menu' | 'pick'>(initialView);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const apply = (date: Date, rule = '', allDay = false) => {
    void requestPushPermission();
    onApply({ remindAt: date.toISOString(), allDay, rrule: rule || null, timezone });
    onDone();
  };
  return view === 'menu' ? (
    <ReminderMenu
      hasReminder={reminder !== null}
      onPreset={(d) => apply(d)}
      onPick={() => setView('pick')}
      onDelete={() => {
        onDelete();
        onDone();
      }}
    />
  ) : (
    <ReminderPick reminder={reminder} onBack={() => setView('menu')} onSave={apply} />
  );
}

function ReminderMenu({
  hasReminder,
  onPreset,
  onPick,
  onDelete,
}: {
  hasReminder: boolean;
  onPreset: (d: Date) => void;
  onPick: () => void;
  onDelete: () => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  const { data: settings } = useQuery(settingsQuery);
  // Keep's own line when reminders also go to Google Tasks.
  const { integration: google } = useGoogleIntegration();
  const now = new Date();
  const morning = settings?.reminderMorning ?? '08:00';
  const afternoon = settings?.reminderAfternoon ?? '13:00';
  const evening = settings?.reminderEvening ?? '18:00';
  // "Later today" is the next slot still ahead; Keep drops the row once the
  // last one (night, 20:00) has passed.
  const laterToday = [afternoon, evening, '20:00'].map((s) => at(now, s)).find((d) => d > now);
  const tomorrow = at(new Date(now.getTime() + 86_400_000), morning);
  const nextWeek = at(nextMonday(now), morning);
  // Keep: "6:00 PM" (no leading zero, U+202F before PM), "seg., 08:00".
  const time = (d: Date) => formatClockTime(d.toISOString(), i18n.language);
  const weekdayTime = (d: Date) => formatWeekdayTime(d.toISOString(), i18n.language);

  return (
    <div role="menu" className={`${boxClass} w-[302px] py-[6px]`}>
      <div className="p-[15px] text-(--k-reminder-title) text-[14px] leading-4">
        {t('remindLater')}
      </div>
      <div className="px-[15px] pb-[15px] text-(--k-reminder-title) text-[13px] leading-[15px] opacity-90">
        {google?.tasksSync ? t('savedInGoogleTasks') : t('savedHere')}
      </div>
      {laterToday && (
        <MenuRow
          label={t('laterToday')}
          time={time(laterToday)}
          onClick={() => onPreset(laterToday)}
        />
      )}
      <MenuRow label={t('tomorrow')} time={time(tomorrow)} onClick={() => onPreset(tomorrow)} />
      <MenuRow
        label={t('nextWeek')}
        time={weekdayTime(nextWeek)}
        onClick={() => onPreset(nextWeek)}
      />
      <MenuRow label={t('pickDateTime')} clock onClick={onPick} />
      {hasReminder && <MenuRow label={t('deleteReminder')} onClick={onDelete} />}
    </div>
  );
}

/** A 35px menu row; rows sit 5px apart (block margins that collapse). */
function MenuRow({
  label,
  time,
  clock,
  onClick,
}: {
  label: string;
  time?: string;
  clock?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="my-[5px] block h-[35px] w-full cursor-pointer px-[15px] py-[10px] text-left outline-none hover:bg-(--k-reminder-hover) focus-visible:bg-(--k-reminder-hover)"
    >
      <span className="flex text-[13px] leading-[15px]">
        <span
          className={`relative min-w-0 flex-1 text-(--k-reminder-item) ${clock ? 'pl-[25px]' : ''}`}
        >
          {clock && (
            <span className="absolute top-0 left-0 flex h-[15px] w-[15px] text-(--k-reminder-title)">
              <Icon svg={clockSvg} size={15} />
            </span>
          )}
          {label}
        </span>
        {time && <span className="ml-[10px] text-(--k-reminder-time)">{time}</span>}
      </span>
    </button>
  );
}

type Dropdown = 'date' | 'time' | 'repeat' | null;

function ReminderPick({
  reminder,
  onBack,
  onSave,
}: {
  reminder: ReminderDraft | null;
  onBack: () => void;
  onSave: (date: Date, rule: string, allDay: boolean) => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  const { data: settings } = useQuery(settingsQuery);
  const initial = reminder
    ? reminder.allDay
      ? reminderDay(reminder.remindAt, reminder.timezone)
      : new Date(reminder.remindAt)
    : null;
  const [allDay, setAllDay] = useState(reminder?.allDay ?? false);
  // Keep starts from tomorrow morning when there is no reminder yet.
  const [day, setDay] = useState<Date>(() =>
    startOfDay(initial ?? new Date(Date.now() + 86_400_000)),
  );
  const [clock, setClock] = useState<string>(() =>
    initial && !reminder?.allDay ? hhmm(initial) : (settings?.reminderMorning ?? '08:00'),
  );
  const [customTime, setCustomTime] = useState(false);
  const [rrule, setRrule] = useState(() => {
    const existing = reminder?.rrule ?? '';
    if (existing && !RECURRENCES.some((r) => r.value === existing)) return 'CUSTOM';
    return existing;
  });
  const [customRule, setCustomRule] = useState(
    () => parseCustomRule(reminder?.rrule ?? '') ?? { freq: 'WEEKLY' as CustomFreq, interval: 2 },
  );
  // A rule can say more than the two fields here do (days of the week, an end):
  // it stays as it is until one of them changes.
  const [keptRule, setKeptRule] = useState(() => (rrule === 'CUSTOM' ? reminder?.rrule : null));
  const editCustomRule = (change: Partial<typeof customRule>) => {
    setKeptRule(null);
    setCustomRule((c) => ({ ...c, ...change }));
  };
  const [open, setOpen] = useState<Dropdown>(null);
  const toggle = (d: Dropdown) => setOpen((o) => (o === d ? null : d));

  const effectiveRule =
    rrule === 'CUSTOM'
      ? (keptRule ?? `FREQ=${customRule.freq};INTERVAL=${customRule.interval}`)
      : rrule;
  const dateLabel = new Intl.DateTimeFormat(i18n.language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(day);
  const slots = [
    { key: 'slotMorning', time: settings?.reminderMorning ?? '08:00' },
    { key: 'slotAfternoon', time: settings?.reminderAfternoon ?? '13:00' },
    { key: 'slotEvening', time: settings?.reminderEvening ?? '18:00' },
    { key: 'slotNight', time: '20:00' },
  ];
  const repeatLabel = t(RECURRENCES.find((r) => r.value === rrule)?.key ?? 'recurNone');

  return (
    <div className="relative w-[300px] bg-(--k-menu-bg) text-left font-sans shadow-(--k-menu-shadow)">
      <button
        type="button"
        aria-label={t('shell:goBack')}
        data-tooltip={t('shell:goBack')}
        onClick={onBack}
        className="absolute top-[10px] left-[10px] flex h-[26px] w-[26px] items-center justify-center rounded-full text-(--k-glyph) opacity-54 outline-none hover:opacity-87 focus-visible:bg-(--k-hover-strong)"
      >
        <Icon svg={arrowBackSvg} size={18} />
      </button>
      <div className="py-[15px] pr-[15px] pl-[40px] text-(--k-reminder-title) text-[14px] leading-4">
        {t('pickDateTime')}
      </div>
      <div className="h-px bg-(--k-reminder-rule)" />

      <div className="mt-[15px] flex flex-col gap-[15px] px-[15px] pb-[15px]">
        <PickField
          label={t('addDate')}
          optionsLabel={t('dateOptions')}
          value={dateLabel}
          open={open === 'date'}
          onToggle={() => toggle('date')}
        >
          <Calendar
            value={day}
            onPick={(d) => {
              setDay(d);
              setOpen(null);
            }}
          />
        </PickField>
        <PickField
          label={t('addTime')}
          optionsLabel={t('timeOptions')}
          value={
            allDay
              ? t('slotAllDay')
              : customTime
                ? ''
                : formatClockTime(at(day, clock).toISOString(), i18n.language)
          }
          open={open === 'time'}
          onToggle={() => toggle('time')}
          field={
            customTime ? (
              <input
                type="time"
                value={clock}
                aria-label={t('addTime')}
                onChange={(e) => e.target.value && setClock(e.target.value)}
                className="h-[26px] w-full border-(--k-label-field-rule) border-b bg-transparent pr-[26px] text-(--k-reminder-item) text-[13px] outline-none"
              />
            ) : undefined
          }
        >
          {slots.map((s) => (
            <DropdownRow
              key={s.key}
              label={t(s.key)}
              value={formatClockTime(at(day, s.time).toISOString(), i18n.language)}
              onClick={() => {
                setClock(s.time);
                setAllDay(false);
                setCustomTime(false);
                setOpen(null);
              }}
            />
          ))}
          <DropdownRow
            label={t('slotAllDay')}
            onClick={() => {
              setAllDay(true);
              setCustomTime(false);
              setOpen(null);
            }}
          />
          <DropdownRow
            label={t('slotCustom')}
            onClick={() => {
              setAllDay(false);
              setCustomTime(true);
              setOpen(null);
            }}
          />
        </PickField>
        <PickField
          optionsLabel={t('repeatOptions')}
          value={repeatLabel.replace(/…$/, '')}
          open={open === 'repeat'}
          onToggle={() => toggle('repeat')}
        >
          {RECURRENCES.map((r) => (
            <DropdownRow
              key={r.value}
              label={t(r.key).replace(/…$/, '')}
              onClick={() => {
                setRrule(r.value);
                setOpen(null);
              }}
            />
          ))}
        </PickField>
        {rrule === 'CUSTOM' && (
          <div className="flex items-center gap-2 text-(--k-reminder-item) text-[13px]">
            {t('repeatEvery')}
            <input
              type="number"
              min={1}
              max={999}
              value={customRule.interval}
              aria-label={t('repeatInterval')}
              onChange={(e) =>
                editCustomRule({
                  interval: Math.max(1, Math.min(999, Number(e.target.value) || 1)),
                })
              }
              className="w-14 border-(--k-label-field-rule) border-b bg-transparent text-[13px] outline-none"
            />
            <Select
              value={customRule.freq}
              options={CUSTOM_FREQ_OPTIONS.map(({ value, key }) => ({
                value,
                label: t(key, { count: customRule.interval }),
              }))}
              label={t('repeatUnit')}
              size="md"
              className="flex-1"
              onChange={(freq) => editCustomRule({ freq })}
            />
          </div>
        )}
      </div>

      <div className="flex justify-end px-[5px] pt-[5px] pb-[13px]">
        <button
          type="button"
          onClick={() => {
            const date = at(day, allDay ? ALL_DAY_TIME : clock);
            if (!Number.isNaN(date.getTime())) onSave(date, effectiveRule, allDay);
          }}
          className="rounded-[4px] px-6 py-2 font-display font-medium text-(--k-close-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-close-hover) focus-visible:bg-(--k-close-hover)"
        >
          {t('common:save')}
        </button>
      </div>
    </div>
  );
}

/** Keep's underlined 250px field with a 26px drop-down button at its end. */
function PickField({
  label,
  optionsLabel,
  value,
  open,
  onToggle,
  field,
  children,
}: {
  label?: string;
  optionsLabel: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  field?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="relative h-[26px] w-[250px]">
      {field ?? (
        <button
          type="button"
          aria-label={label ? `${label}: ${value}` : value}
          aria-expanded={open}
          onClick={onToggle}
          className="block h-[26px] w-full truncate border-(--k-label-field-rule) border-b pr-[26px] text-left text-(--k-reminder-item) text-[13px] leading-[25px] outline-none focus-visible:border-(--k-reminder-title)"
        >
          {value}
        </button>
      )}
      <button
        type="button"
        aria-label={optionsLabel}
        data-tooltip={optionsLabel}
        aria-expanded={open}
        onClick={onToggle}
        className="absolute top-0 right-0 flex h-[26px] w-[26px] items-center justify-center text-(--k-glyph) opacity-54 outline-none hover:opacity-87"
      >
        <Icon svg={dropSvg} size={18} />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-10 min-w-[250px] bg-(--k-menu-bg) py-[6px] shadow-(--k-menu-shadow)">
          {children}
        </div>
      )}
    </div>
  );
}

function DropdownRow({
  label,
  value,
  onClick,
}: {
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex h-[35px] w-full items-center px-4 text-left text-[13px] outline-none hover:bg-(--k-reminder-hover) focus-visible:bg-(--k-reminder-hover)"
    >
      <span className="flex-1 text-(--k-reminder-item)">{label}</span>
      {value && <span className="ml-[10px] text-(--k-reminder-time)">{value}</span>}
    </button>
  );
}

/** Keep's month grid: past days greyed, today shaded, the chosen day bold. */
function Calendar({ value, onPick }: { value: Date; onPick: (d: Date) => void }) {
  const { i18n, t } = useTranslation('reminders');
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const today = startOfDay(new Date());
  const cells = useMemo(() => {
    const first = new Date(month);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [month]);
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: 'short' });
  const longDate = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long' });
  const monthLabel = new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
  }).format(month);
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  return (
    <div className="w-[208px] px-[6px] pb-[4px] text-[11px] text-(--k-reminder-item)">
      <div className="flex h-[24px] items-center justify-between font-bold">
        <button
          type="button"
          aria-label={t('previousMonth')}
          onClick={() => shift(-1)}
          className="px-2"
        >
          «
        </button>
        <span>{monthLabel}</span>
        <button type="button" aria-label={t('nextMonth')} onClick={() => shift(1)} className="px-2">
          »
        </button>
      </div>
      <div className="grid grid-cols-7 border-(--k-reminder-rule) border-b text-center text-(--k-reminder-time)">
        {cells.slice(0, 7).map((d) => (
          <span key={d.toISOString()}>{weekday.format(d)}</span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d) => {
          const past = d < today;
          const isToday = d.getTime() === today.getTime();
          const chosen = d.getTime() === startOfDay(value).getTime();
          const other = d.getMonth() !== month.getMonth();
          return (
            <button
              key={d.toISOString()}
              type="button"
              disabled={past}
              aria-pressed={chosen}
              aria-label={longDate.format(d)}
              onClick={() => onPick(d)}
              className={`h-[35px] text-center outline-none ${
                past || other ? 'text-(--k-reminder-time) opacity-60' : ''
              } ${isToday ? 'bg-(--k-reminder-hover)' : ''} ${chosen ? 'font-bold' : ''} hover:bg-(--k-reminder-hover) disabled:cursor-default disabled:hover:bg-transparent`}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The picker wired to a persisted note's reminder mutations. */
export function NoteReminderPicker({
  note,
  onDone,
  initialView,
}: {
  note: FullNote;
  onDone: () => void;
  initialView?: 'menu' | 'pick';
}) {
  const m = useReminderMutations();
  return (
    <ReminderPicker
      reminder={note.reminder}
      onApply={(body) => m.set.mutate({ noteId: note.id, body })}
      onDelete={() => m.remove.mutate(note.id)}
      onDone={onDone}
      initialView={initialView}
    />
  );
}
