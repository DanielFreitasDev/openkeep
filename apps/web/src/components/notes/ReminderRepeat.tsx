import { type ReactNode, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dropSvg from '../../assets/icons/arrow-drop-down-18.svg?raw';
import {
  isLastOfMonth,
  nthWeekday,
  type Repeat,
  type RepeatUnit,
  repeatSentence,
  weekdayName,
  weekdayOf,
  weekOfMonth,
} from '../../lib/reminder-rule.js';
import { formatDay, parseDay } from '../../lib/reminder-time.js';
import { DayPicker } from './DayPicker.js';
import {
  Hanging,
  HangingField,
  OptionList,
  PickerHead,
  PickerRule,
  PickInput,
  pickerAnswerClass,
  pickerBoxClass,
  RoundButton,
} from './ReminderFields.js';

const UNITS: Record<RepeatUnit, 'unitDay' | 'unitWeek' | 'unitMonth' | 'unitYear'> = {
  day: 'unitDay',
  week: 'unitWeek',
  month: 'unitMonth',
  year: 'unitYear',
};
const UNIT_KEYS = Object.keys(UNITS) as RepeatUnit[];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** A whole number of times, one at least; null for anything else that was typed. */
function countOf(text: string): number | null {
  const count = Number(text.trim());
  return Number.isInteger(count) && count >= 1 ? count : null;
}

/**
 * Keep's "Repeat" view (MATRIX REM-06): every how many days, weeks, months or
 * years, on which days, and until when, with the whole of it said in a
 * sentence. Every change counts at once; "Done" and the arrow only go back.
 */
export function ReminderRepeat({
  repeat,
  day,
  onChange,
  onDone,
}: {
  repeat: Repeat;
  /** The day of the reminder, which "the same day" and "the second Tuesday" are about. */
  day: Date;
  onChange: (change: Partial<Repeat>) => void;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  const lang = i18n.language;
  const [opened, setOpened] = useState<{ list: 'unit' | 'until'; focused: boolean } | null>(null);
  const groups = useId();
  const unitButtonRef = useRef<HTMLButtonElement>(null);
  const untilRef = useRef<HTMLInputElement>(null);
  const close = (list: 'unit' | 'until') => setOpened((o) => (o?.list === list ? null : o));

  const putUnit = (unit: RepeatUnit) =>
    // Weeks begin with the reminder's own weekday picked.
    onChange({
      unit,
      days: unit === 'week' && !repeat.days.length ? [weekdayOf(day)] : repeat.days,
    });
  const typeUnit = (text: string) => {
    const unit = UNIT_KEYS.find((u) => text.toLowerCase().includes(t(UNITS[u]).toLowerCase()));
    if (unit && unit !== repeat.unit) putUnit(unit);
  };

  const month = repeat.unit === 'month';
  return (
    <div data-reminder-box="" className={`${pickerBoxClass} max-w-[400px]`}>
      <PickerHead title={t('repeat')} onBack={onDone} />

      <Section label={t('every')} below={month}>
        <div className="flex">
          <PickInput
            value={String(repeat.every)}
            label={t('repeatInterval')}
            inputMode="numeric"
            maxLength={4}
            onType={(text) => {
              const every = countOf(text);
              if (every) onChange({ every });
            }}
            className="w-[30px] text-center"
          />
          <HangingField className="ml-[10px] w-[110px]" onLeave={() => close('unit')}>
            <PickInput
              value={t(UNITS[repeat.unit])}
              label={t('repeatUnit')}
              onMouseDown={(e) => {
                e.preventDefault();
                setOpened({ list: 'unit', focused: true });
              }}
              onArrowDown={() => setOpened({ list: 'unit', focused: true })}
              onType={typeUnit}
              className="block w-full cursor-pointer"
            />
            <RoundButton
              ref={unitButtonRef}
              svg={dropSvg}
              label={t('repeatOptions')}
              aria-haspopup="menu"
              aria-expanded={opened?.list === 'unit'}
              onClick={() => setOpened({ list: 'unit', focused: true })}
              className="absolute top-0 right-0"
            />
            {opened?.list === 'unit' && (
              <Hanging className="w-full">
                <OptionList
                  label={t('repeatUnit')}
                  focused
                  className="w-full rounded-[4px] shadow-(--k-menu-shadow)"
                  rowClass="px-[15px] py-[10px] font-display text-[14px] leading-5 tracking-[0.2px]"
                  options={UNIT_KEYS.map((unit) => ({
                    key: unit,
                    label: t(UNITS[unit]),
                    onPick: () => {
                      putUnit(unit);
                      unitButtonRef.current?.focus();
                      close('unit');
                    },
                  }))}
                />
              </Hanging>
            )}
          </HangingField>
        </div>
        {repeat.unit === 'week' && (
          <div className="mt-[10px] flex w-[200px] flex-wrap">
            {WEEKDAYS.map((weekday) => {
              const picked = repeat.days.includes(weekday);
              return (
                <button
                  key={weekday}
                  type="button"
                  aria-pressed={picked}
                  onClick={() =>
                    onChange({
                      days: WEEKDAYS.filter((d) =>
                        d === weekday ? !picked : repeat.days.includes(d),
                      ),
                    })
                  }
                  className={`mr-[5px] mb-[3px] h-8 w-8 overflow-hidden rounded-full border text-center text-[11px] leading-[30px] outline-offset-1 focus-visible:outline-2 focus-visible:outline-(--k-focus-frame) ${
                    picked
                      ? 'border-[#3367d6] bg-[#3367d6] text-white'
                      : 'border-[#d1d1d1] bg-[#fafafa] text-[#5f6368] hover:text-[#212121]'
                  }`}
                >
                  {weekdayName(weekday, lang, 'short')}
                </button>
              );
            })}
          </div>
        )}
        {month && (
          <div role="radiogroup" aria-label={t('unitMonth')} className="w-[370px] max-w-full">
            <Choice
              group={`${groups}month`}
              checked={repeat.month === 'same'}
              label={t('monthSame')}
              onPick={() => onChange({ month: 'same' })}
            />
            <Choice
              group={`${groups}month`}
              checked={repeat.month === 'weekday'}
              label={t(
                'monthWeekday',
                nthWeekday({ week: weekOfMonth(day), weekday: weekdayOf(day) }, t, lang),
              )}
              onPick={() => onChange({ month: 'weekday' })}
            />
            {(isLastOfMonth(day) || repeat.month === 'last') && (
              <Choice
                group={`${groups}month`}
                checked={repeat.month === 'last'}
                label={t('monthLast')}
                onPick={() => onChange({ month: 'last' })}
              />
            )}
          </div>
        )}
      </Section>
      <PickerRule />

      <Section label={t('ends')}>
        <div role="radiogroup" aria-label={t('ends')}>
          <Choice
            group={`${groups}ends`}
            checked={repeat.ends === 'never'}
            label={t('endsNever')}
            onPick={() => onChange({ ends: 'never' })}
          />
          <Choice
            group={`${groups}ends`}
            checked={repeat.ends === 'after'}
            label={t('endsAfter')}
            name={`${t('endsAfter')} ${repeat.count} ${t('endsTimes')}`}
            onPick={() => onChange({ ends: 'after' })}
          >
            <PickInput
              value={String(repeat.count)}
              label={t('endsTimes')}
              inputMode="numeric"
              maxLength={4}
              onType={(text) => onChange({ ends: 'after', count: countOf(text) ?? repeat.count })}
              className="mx-[5px] mt-[5px] w-[30px] text-center"
            />
            <span className="mt-[10px]">{t('endsTimes')}</span>
          </Choice>
          <Choice
            group={`${groups}ends`}
            checked={repeat.ends === 'on'}
            label={t('endsOn')}
            name={`${t('endsOn')} ${formatDay(repeat.until, lang)}`}
            onPick={() => onChange({ ends: 'on' })}
          >
            <HangingField
              className="mt-[5px] ml-[5px] w-[150px] self-start"
              onLeave={() => close('until')}
            >
              <PickInput
                ref={untilRef}
                value={formatDay(repeat.until, lang)}
                label={t('endsOn')}
                onMouseDown={() => setOpened({ list: 'until', focused: false })}
                onArrowDown={() => setOpened({ list: 'until', focused: true })}
                onType={(text) =>
                  onChange({ ends: 'on', until: parseDay(text, lang) ?? repeat.until })
                }
                className="block w-full cursor-pointer"
              />
              <RoundButton
                svg={dropSvg}
                label={t('endDateOptions')}
                aria-haspopup="dialog"
                aria-expanded={opened?.list === 'until'}
                onClick={(e) => {
                  if (e.detail > 0) untilRef.current?.focus();
                  setOpened({ list: 'until', focused: e.detail === 0 });
                }}
                className="absolute top-0 right-0"
              />
              {opened?.list === 'until' && (
                <Hanging>
                  <DayPicker
                    key={+repeat.until}
                    value={repeat.until}
                    label={t('endDateOptions')}
                    focused={opened.focused}
                    onPick={(until) => {
                      onChange({ ends: 'on', until });
                      untilRef.current?.focus();
                      close('until');
                    }}
                  />
                </Hanging>
              )}
            </HangingField>
          </Choice>
        </div>
      </Section>
      <PickerRule />

      <div aria-live="polite" className="break-words p-[15px] font-bold">
        {repeatSentence(repeat, day, t, lang)}
      </div>
      <div className="px-[5px] pt-[5px] pb-[13px] text-right">
        <button type="button" onClick={onDone} className={pickerAnswerClass}>
          {t('repeatDone')}
        </button>
      </div>
    </div>
  );
}

/** A name on the left and what it is about beside it, or under it when there is no room. */
function Section({
  label,
  below = false,
  children,
}: {
  label: string;
  below?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap p-[15px]">
      <span className="w-[100px] flex-none leading-[30px]">{label}</span>
      <div className={below ? 'min-w-0 basis-full' : ''}>{children}</div>
    </div>
  );
}

/** One of Keep's radio rows: a press anywhere on it, or typing in it, picks it. */
function Choice({
  group,
  checked,
  label,
  name,
  onPick,
  children,
}: {
  /** The rows of one group share a name, which is how the arrow keys walk them. */
  group: string;
  checked: boolean;
  label: string;
  /** What it is called when more than its label says it. */
  name?: string;
  onPick: () => void;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the row only makes its radio button bigger for the pointer
    // biome-ignore lint/a11y/useKeyWithClickEvents: the radio button itself answers the keys
    <div className="flex min-h-[35px]" onClick={() => !checked && onPick()}>
      <input
        id={id}
        type="radio"
        name={group}
        checked={checked}
        aria-label={name}
        onChange={onPick}
        className="mt-[10px] h-[15px] w-[15px] flex-none cursor-pointer appearance-none rounded-full border border-(--k-radio-line) p-[3px] outline-offset-2 checked:[background:linear-gradient(var(--k-radio-dot),var(--k-radio-dot))_center/1px_1px_no-repeat_content-box,var(--k-reminder-title)_content-box] focus-visible:outline-2 focus-visible:outline-(--k-focus-frame)"
      />
      <label htmlFor={id} className="mt-[10px] cursor-pointer pl-[10px]">
        {label}
      </label>
      {children}
    </div>
  );
}
