import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import clockSvg from '../../assets/icons/clock.svg?raw';
import { localeFor } from '../../i18n/locales.js';
import { weekdayName, weekdayOf } from '../../lib/reminder-rule.js';
import { addDays, sameDay, startOfDay } from '../../lib/reminder-time.js';
import { Icon } from '../Icon.js';

const firstOfMonth = (day: Date) => new Date(day.getFullYear(), day.getMonth(), 1);

/** The same day `n` months on, or that month's last when it has no such day. */
function addMonths(day: Date, n: number): Date {
  const last = new Date(day.getFullYear(), day.getMonth() + n + 1, 0).getDate();
  return new Date(day.getFullYear(), day.getMonth() + n, Math.min(day.getDate(), last));
}

/** The weeks a month touches; Keep shows no more than those. */
function weeksOf(month: Date, weekStart: number): Date[][] {
  const lead = (month.getDay() - weekStart + 7) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((lead + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, i) => addDays(month, week * 7 + i - lead)),
  );
}

const focusActiveDay = (grid: HTMLElement | null) =>
  grid?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus({ preventScroll: true });

const arrowClass =
  'w-7 cursor-pointer font-bold text-[13.33px] leading-[15px] focus-visible:outline-2 focus-visible:outline-(--primary)';

/**
 * Keep's little calendar (MATRIX REM-05): the days gone by can be looked at but
 * not picked. Its days are walked with the arrows, Home, End and Page Up/Down.
 */
export function DayPicker({
  value,
  label,
  focused,
  onPick,
}: {
  value: Date;
  label: string;
  /** The keys opened it: the chosen day takes the focus. */
  focused: boolean;
  onPick: (day: Date) => void;
}) {
  const { t, i18n } = useTranslation('reminders');
  const { code, dateFns } = localeFor(i18n.language);
  const gridRef = useRef<HTMLTableElement>(null);
  const [today] = useState(() => startOfDay(new Date()));
  // The day the keys are on; its month is the one on show.
  const [active, setActive] = useState(() => startOfDay(value));
  const weekStart = dateFns.options?.weekStartsOn ?? 0;
  const weeks = weeksOf(firstOfMonth(active), weekStart);
  const title = new Intl.DateTimeFormat(code, { month: 'long', year: 'numeric' }).format(active);
  const shortMonth = new Intl.DateTimeFormat(code, { month: 'short' });

  useEffect(() => {
    if (focused) focusActiveDay(gridRef.current);
  }, [focused]);

  const pick = (day: Date) => {
    if (day >= today) onPick(day);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const inWeek = (active.getDay() - weekStart + 7) % 7;
    const to: Record<string, () => Date> = {
      ArrowLeft: () => addDays(active, -1),
      ArrowRight: () => addDays(active, 1),
      ArrowUp: () => addDays(active, -7),
      ArrowDown: () => addDays(active, 7),
      Home: () => addDays(active, -inWeek),
      End: () => addDays(active, 6 - inWeek),
      PageUp: () => addMonths(active, -1),
      PageDown: () => addMonths(active, 1),
    };
    if (e.key === 'Enter' || e.key === ' ') pick(active);
    else if (to[e.key]) {
      flushSync(() => setActive(to[e.key]!()));
      focusActiveDay(gridRef.current);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      role="dialog"
      aria-label={label}
      className="w-max border border-(--k-calendar-line) bg-(--k-calendar-bg) text-(--k-reminder-item) shadow-(--k-menu-shadow) [font-family:Arial,sans-serif]"
    >
      <div className="flex h-[19px] items-center">
        <button
          type="button"
          aria-label={t('previousMonth')}
          onClick={() => setActive(addMonths(active, -1))}
          className={arrowClass}
        >
          «
        </button>
        <span aria-live="polite" className="flex-1 text-center text-[12px] leading-[normal]">
          {title}
        </span>
        <button
          type="button"
          aria-label={t('nextMonth')}
          onClick={() => setActive(addMonths(active, 1))}
          className={arrowClass}
        >
          »
        </button>
      </div>
      <table
        ref={gridRef}
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern (arrow keys between days) on a real table
        role="grid"
        aria-label={title}
        onKeyDown={onKeyDown}
        className="border-collapse text-center text-[10px] leading-[normal]"
      >
        <thead>
          <tr>
            {weeks[0]?.map((day) => (
              <th
                key={+day}
                scope="col"
                abbr={weekdayName(weekdayOf(day), i18n.language)}
                className="border-(--k-calendar-line) border-y px-[3px] py-px font-normal"
              >
                {weekdayName(weekdayOf(day), i18n.language, 'short')}
              </th>
            ))}
          </tr>
        </thead>
        {/* On the cells themselves this colour would turn their words subpixel. */}
        <tbody className="bg-(--k-calendar-day)">
          {weeks.map((week) => (
            <tr key={+week[0]!}>
              {week.map((day) => {
                const past = day < today;
                const chosen = sameDay(day, value);
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the grid answers the keys for its days
                  <td
                    key={+day}
                    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: gridcell of the ARIA grid pattern (roving tabindex)
                    role="gridcell"
                    tabIndex={sameDay(day, active) ? 0 : -1}
                    aria-label={`${day.getDate()} ${shortMonth.format(day)}`}
                    aria-selected={chosen}
                    aria-disabled={past || undefined}
                    aria-current={sameDay(day, today) ? 'date' : undefined}
                    onClick={() => pick(day)}
                    className={`relative box-content h-[18px] w-[22px] px-[3px] pt-[16px] pb-px outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary)] ${
                      past ? 'cursor-default' : 'cursor-pointer'
                    } ${sameDay(day, today) ? 'bg-(--k-calendar-today)' : ''} ${
                      past
                        ? 'text-(--k-reminder-off)'
                        : day.getMonth() === active.getMonth()
                          ? ''
                          : 'text-[#888]'
                    } ${chosen ? 'font-bold' : ''}`}
                  >
                    {chosen && (
                      <Icon
                        svg={clockSvg}
                        size={10}
                        className="-translate-x-1/2 absolute top-1 left-1/2 text-(--k-glyph)"
                      />
                    )}
                    {day.getDate()}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
