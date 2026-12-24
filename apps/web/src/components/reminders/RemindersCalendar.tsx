import chevronLeftSvg from '@material-symbols/svg-700/outlined/chevron_left.svg?raw';
import chevronRightSvg from '@material-symbols/svg-700/outlined/chevron_right.svg?raw';
import snoozeSvg from '@material-symbols/svg-700/outlined/snooze.svg?raw';
import updateSvg from '@material-symbols/svg-700/outlined/update.svg?raw';
import type { FullNote, ReminderOccurrence } from '@openkeep/shared';
import { keepPreviousData, useIsMutating, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRevealed } from '../../hooks/use-protection.js';
import { formatClockTime } from '../../lib/dates.js';
import { setEditorOrigin } from '../../lib/editor-origin.js';
import { notesQuery } from '../../lib/notes-api.js';
import {
  addDays,
  addMonths,
  dayKeyOf,
  dayTitle,
  firstDayOfWeek,
  groupByDay,
  monthCells,
  monthTitle,
  noteCaption,
  queryWindow,
  weekdayNames,
} from '../../lib/reminder-calendar.js';
import { fetchOccurrences } from '../../lib/reminders-api.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';

/** Entries a day cell shows before "+N more". */
const VISIBLE_PER_DAY = 3;

/** Today's day key, refreshed at local midnight and when the tab comes back. */
function useToday(): string {
  const [today, setToday] = useState(() => dayKeyOf(Date.now()));
  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      setToday(dayKeyOf(Date.now()));
      window.clearTimeout(timer);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      timer = window.setTimeout(refresh, next.getTime() - now.getTime());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return today;
}

/** What changes a reminder's place on the calendar, so a change refetches the month. */
function reminderSignature(notes: FullNote[] | undefined): string {
  if (!notes) return '';
  const parts: string[] = [];
  for (const n of notes) {
    const r = n.reminder;
    if (!r || n.trashedAt !== null || n.isTemplate) continue;
    parts.push(
      `${n.id}|${r.remindAt}|${r.allDay}|${r.rrule ?? ''}|${r.timezone}|${r.snoozedUntil ?? ''}|${r.rangAt ?? ''}|${r.completedAt ?? ''}`,
    );
  }
  return parts.join(';');
}

/** One reminder on a day: its time if it has one, the note's caption, and what kind of reminder it is. */
function CalendarEntry({
  occurrence: o,
  note,
  tabbable,
  locale,
  protectedHidden,
  onOpen,
}: {
  occurrence: ReminderOccurrence;
  note: FullNote;
  tabbable: boolean;
  locale: string;
  /** The note is protected and still behind the curtain: show no words. */
  protectedHidden: boolean;
  onOpen: (note: FullNote, source: Element) => void;
}) {
  const { t } = useTranslation('reminders');
  const caption = protectedHidden ? t('calendarProtected') : noteCaption(note) || t('untitled');
  const states = [
    o.day ? t('slotAllDay') : null,
    o.completed ? t('calendarDone') : null,
    o.snoozed ? t('calendarSnoozed') : null,
    o.recurring ? t('calendarRepeats') : null,
  ].filter(Boolean);
  return (
    <button
      type="button"
      data-entry
      data-note-id={o.noteId}
      tabIndex={tabbable ? 0 : -1}
      onClick={(e) => onOpen(note, e.currentTarget)}
      className={`flex w-full min-w-0 items-center gap-1 rounded-md bg-surface-container px-1.5 py-0.5 text-left text-[0.75rem] leading-5 hover:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary) ${
        // As the chip: faded once it has rung, struck through when completed.
        o.completed
          ? 'text-on-surface-variant line-through'
          : o.done
            ? 'text-on-surface-variant'
            : 'text-on-surface'
      }`}
    >
      {!o.day && <span className="flex-none font-medium">{formatClockTime(o.at, locale)}</span>}
      <span className="min-w-0 flex-1 truncate">{caption}</span>
      {o.snoozed && <Icon svg={snoozeSvg} size={13} className="flex-none" />}
      {o.recurring && <Icon svg={updateSvg} size={13} className="flex-none" />}
      {states.length > 0 && <span className="sr-only">{states.map((x) => `, ${x}`).join('')}</span>}
    </button>
  );
}

/**
 * The Reminders page as a month: each day lists the notes whose reminder falls
 * on it. Read-only — an entry opens the note, and everything about the
 * reminder is edited there. The occurrences come from the server, which owns
 * the recurrence rules and each reminder's time zone; the note's words come
 * from the notes the page already holds, so a protected note stays a lock.
 */
export function RemindersCalendar() {
  const { t, i18n } = useTranslation('reminders');
  const locale = i18n.language;
  const navigate = useNavigate();
  const revealed = useRevealed();
  const setUnlockPrompt = useUiStore((s) => s.setUnlockPrompt);
  const headingId = useId();
  const gridRef = useRef<HTMLTableElement>(null);
  const focusPending = useRef(false);

  const today = useToday();
  const [active, setActive] = useState(() => dayKeyOf(Date.now()));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const weekStart = useMemo(() => firstDayOfWeek(locale), [locale]);
  const [year, month] = useMemo(() => {
    const [y, m] = active.split('-').map(Number) as [number, number];
    return [y, m - 1] as const;
  }, [active]);
  const cells = useMemo(() => monthCells(year, month, weekStart), [year, month, weekStart]);
  const range = useMemo(() => queryWindow(cells), [cells]);

  const { data: notes } = useQuery(notesQuery);
  const signature = useMemo(() => reminderSignature(notes), [notes]);
  // A reminder saved a moment ago is still on its way to the server; asking
  // before it lands would paint the old answer over the new one.
  const saving = useIsMutating() > 0;
  const occurrences = useQuery({
    queryKey: ['reminder-occurrences', range.from, range.to, signature],
    queryFn: () => fetchOccurrences(range.from, range.to),
    placeholderData: keepPreviousData,
    enabled: !saving,
  });

  const notesById = useMemo(() => new Map((notes ?? []).map((n) => [n.id, n])), [notes]);
  const byDay = useMemo(() => {
    const shown = (occurrences.data?.occurrences ?? []).filter((o) => {
      const note = notesById.get(o.noteId);
      return note !== undefined && note.trashedAt === null && !note.isTemplate;
    });
    return groupByDay(shown);
  }, [occurrences.data, notesById]);

  const weekdaysLong = useMemo(() => weekdayNames(locale, weekStart, 'long'), [locale, weekStart]);
  const weekdaysShort = useMemo(
    () => weekdayNames(locale, weekStart, 'short'),
    [locale, weekStart],
  );
  const weeks = useMemo(
    () => Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7)),
    [cells],
  );

  // Keyboard moves hand focus to the new day once it has rendered (the month
  // may have just changed under it).
  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${active}"]`)?.focus();
  }, [active]);

  const goTo = (key: string, moveFocus: boolean) => {
    focusPending.current = moveFocus;
    setActive(key);
  };

  const openNote = (note: FullNote, source: Element) => {
    // The same rule as a card: opening a protected note is the request to unlock it.
    if (note.locked && !revealed) {
      setUnlockPrompt(note.id);
      return;
    }
    setEditorOrigin(note.id, source.getBoundingClientRect());
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, note: note.id }),
      resetScroll: false,
    });
  };

  /** A click on a day (not on one of its entries) selects it. */
  const onGridClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    const day = target.closest<HTMLElement>('[data-day]')?.dataset.day;
    if (day) setActive(day);
  };

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    const onCell = target.hasAttribute('data-day');
    const column =
      Math.max(
        0,
        cells.findIndex((c) => c.key === active),
      ) % 7;
    let next: string | null = null;
    switch (e.key) {
      case 'ArrowLeft':
        next = addDays(active, -1);
        break;
      case 'ArrowRight':
        next = addDays(active, 1);
        break;
      case 'ArrowUp':
        next = addDays(active, -7);
        break;
      case 'ArrowDown':
        next = addDays(active, 7);
        break;
      case 'Home':
        next = addDays(active, -column);
        break;
      case 'End':
        next = addDays(active, 6 - column);
        break;
      case 'PageUp':
        next = addMonths(active, -1);
        break;
      case 'PageDown':
        next = addMonths(active, 1);
        break;
      case 'Enter':
      case ' ':
        // On the day itself, step into its entries.
        if (onCell) {
          const first = target.querySelector<HTMLElement>('[data-entry]');
          if (first) {
            e.preventDefault();
            e.stopPropagation();
            first.focus();
          }
        }
        return;
      case 'Escape': {
        const cell = target.closest<HTMLElement>('[data-day]');
        if (cell && cell !== target) {
          e.preventDefault();
          e.stopPropagation();
          cell.focus();
        }
        return;
      }
      default:
        return;
    }
    e.preventDefault();
    // The grid owns these keys while focus is inside it.
    e.stopPropagation();
    goTo(next, true);
  };

  const toggleExpanded = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const activeEntries = byDay.get(active) ?? [];
  const loading = occurrences.isPending;

  return (
    <section className="pt-2" aria-label={t('calendarRegion')}>
      <div className="flex flex-wrap items-center gap-1 pb-2">
        <IconButton
          svg={chevronLeftSvg}
          label={t('previousMonth')}
          size={40}
          onClick={() => goTo(addMonths(active, -1), false)}
        />
        <IconButton
          svg={chevronRightSvg}
          label={t('nextMonth')}
          size={40}
          onClick={() => goTo(addMonths(active, 1), false)}
        />
        <h2
          id={headingId}
          aria-live="polite"
          className="min-w-0 flex-1 px-2 font-display text-[1.25rem] text-on-surface leading-7 first-letter:uppercase"
        >
          {monthTitle(locale, year, month)}
        </h2>
        <button
          type="button"
          onClick={() => goTo(today, false)}
          className="h-9 rounded-full border border-outline-variant px-4 font-medium text-[0.875rem] text-on-surface hover:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary)"
        >
          {t('calendarToday')}
        </button>
      </div>

      {occurrences.isError && (
        <div
          role="alert"
          className="mb-2 flex items-center gap-3 rounded-lg bg-surface-container px-3 py-2 text-[0.875rem] text-on-surface"
        >
          <span className="flex-1">{t('calendarError')}</span>
          <button
            type="button"
            onClick={() => void occurrences.refetch()}
            className="rounded-full px-3 py-1 font-medium text-(--primary) hover:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary)"
          >
            {t('calendarRetry')}
          </button>
        </div>
      )}
      {occurrences.data?.truncated && (
        <p className="mb-2 text-[0.8125rem] text-on-surface-variant">{t('calendarTruncated')}</p>
      )}

      <div className="overflow-hidden rounded-lg border border-outline-variant">
        <div className="-mr-px -mb-px">
          <table
            ref={gridRef}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the ARIA grid pattern (arrow keys between days) on a real table
            role="grid"
            aria-labelledby={headingId}
            aria-busy={loading}
            onKeyDown={onGridKeyDown}
            onClick={onGridClick}
            className="w-full table-fixed border-separate border-spacing-0"
          >
            <thead>
              <tr>
                {weekdaysShort.map((short, i) => (
                  <th
                    key={weekdaysLong[i]}
                    scope="col"
                    abbr={weekdaysLong[i]}
                    className="border-outline-variant border-r border-b py-1.5 text-center font-medium text-[0.75rem] text-on-surface-variant"
                  >
                    <span aria-hidden="true">{short}</span>
                    <span className="sr-only">{weekdaysLong[i]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week[0]!.key}>
                  {week.map((cell) => {
                    const entries = byDay.get(cell.key) ?? [];
                    const isActive = cell.key === active;
                    const isToday = cell.key === today;
                    const isExpanded = expanded.has(cell.key);
                    const shown = isExpanded ? entries : entries.slice(0, VISIBLE_PER_DAY);
                    const hidden = entries.length - shown.length;
                    const title = dayTitle(locale, cell.key);
                    return (
                      <td
                        key={cell.key}
                        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: gridcell of the ARIA grid pattern (roving tabindex)
                        role="gridcell"
                        data-day={cell.key}
                        tabIndex={isActive ? 0 : -1}
                        aria-selected={isActive}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={
                          entries.length > 0
                            ? t('calendarDayCount', { date: title, count: entries.length })
                            : title
                        }
                        onFocus={(e) => {
                          if (e.target === e.currentTarget && !isActive) setActive(cell.key);
                        }}
                        className={`h-14 border-outline-variant border-r border-b p-1 align-top focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) md:h-28 ${
                          isActive ? 'bg-(--surface-hover)' : ''
                        }`}
                      >
                        <div className="flex justify-center md:justify-start">
                          <span
                            aria-hidden="true"
                            className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[0.8125rem] ${
                              isToday
                                ? 'bg-primary font-medium text-on-primary'
                                : cell.inMonth
                                  ? 'text-on-surface'
                                  : 'text-on-surface-variant'
                            }`}
                          >
                            {cell.day}
                          </span>
                        </div>

                        {/* Wide: the entries themselves. */}
                        <div className="mt-0.5 hidden flex-col gap-0.5 md:flex">
                          {shown.map((o) => {
                            const note = notesById.get(o.noteId);
                            return note ? (
                              <CalendarEntry
                                key={`${o.noteId}-${o.at}`}
                                occurrence={o}
                                note={note}
                                tabbable={isActive}
                                locale={locale}
                                protectedHidden={note.locked && !revealed}
                                onOpen={openNote}
                              />
                            ) : null;
                          })}
                          {entries.length > VISIBLE_PER_DAY && (
                            <button
                              type="button"
                              data-entry
                              tabIndex={isActive ? 0 : -1}
                              aria-expanded={isExpanded}
                              aria-label={
                                isExpanded
                                  ? t('calendarLessLabel', { date: title })
                                  : t('calendarMoreLabel', { count: hidden, date: title })
                              }
                              onClick={() => toggleExpanded(cell.key)}
                              className="rounded-md px-1.5 text-left font-medium text-[0.75rem] text-on-surface-variant leading-5 hover:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary)"
                            >
                              {isExpanded
                                ? t('calendarLess')
                                : t('calendarMore', { count: hidden })}
                            </button>
                          )}
                        </div>

                        {/* Narrow: dots only; the selected day's list sits under the grid. */}
                        {entries.length > 0 && (
                          <div
                            aria-hidden="true"
                            className="mt-1 flex justify-center gap-0.5 md:hidden"
                          >
                            {entries.slice(0, 3).map((o) => (
                              <span
                                key={`${o.noteId}-${o.at}`}
                                className={`h-1.5 w-1.5 rounded-full bg-primary ${o.done ? 'opacity-40' : ''}`}
                              />
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <section className="pt-3 md:hidden" aria-label={dayTitle(locale, active)}>
        <h3 className="pb-1.5 font-medium text-[0.875rem] text-on-surface">
          {dayTitle(locale, active)}
        </h3>
        {activeEntries.length === 0 ? (
          <p className="text-[0.875rem] text-on-surface-variant">{t('calendarDayEmpty')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {activeEntries.map((o) => {
              const note = notesById.get(o.noteId);
              return note ? (
                <li key={`${o.noteId}-${o.at}`}>
                  <CalendarEntry
                    occurrence={o}
                    note={note}
                    tabbable
                    locale={locale}
                    protectedHidden={note.locked && !revealed}
                    onOpen={openNote}
                  />
                </li>
              ) : null;
            })}
          </ul>
        )}
      </section>
    </section>
  );
}
