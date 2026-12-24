import type { FullNote } from '@openkeep/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import doneSvg from '../../assets/icons/done.svg?raw';
import { useMountTransition } from '../../hooks/use-mount-transition.js';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { useReminderMutations } from '../../hooks/use-reminder-mutations.js';
import { passesAt, reminderWhen } from '../../lib/reminder-state.js';
import { RoundButton } from './ReminderFields.js';

/** How long Keep's band takes to come or go. */
const FADE_MS = 218;

/**
 * Keep's "Sent Today, 5:36 AM" atop an open note (MATRIX REM-07): its reminder
 * has gone by and the ✓ marks it as complete. Keep looks for one as the note
 * opens and whenever the note changes, not as the minutes go by, and has it up
 * next to a tip (keep.google.com, 2026-12-23).
 */
export function SentBand({ note }: { note: FullNote }) {
  const { t, i18n } = useTranslation('reminders');
  const { complete } = useReminderMutations();
  const locked = useOfflineLocked();
  const { reminder, trashedAt } = note;
  const words = useMemo(
    () =>
      reminder && !reminder.completedAt && !trashedAt && passesAt(reminder) <= Date.now()
        ? t('sentAt', { when: reminderWhen(reminder, t, i18n.language) })
        : null,
    [reminder, trashedAt, t, i18n.language],
  );
  const { mounted, entered } = useMountTransition(words !== null, FADE_MS);
  // The reminder may already be about its next time while the band goes.
  const [said, setSaid] = useState(words);
  if (words !== null && words !== said) setSaid(words);
  if (!mounted) return null;
  return (
    <div
      data-sent-band=""
      className={`-mx-px -mt-px relative isolate flex min-h-[45px] flex-none items-center border-b px-[15px] py-[7px] font-sans text-(--k-snackbar-text) text-[13px] leading-[normal] transition-opacity duration-[218ms] ease-linear [--k-focus-frame:rgba(255,255,255,0.6)] [--k-glyph:#fff] [border-bottom-color:inherit] starting:opacity-0 ${
        entered ? '' : 'opacity-0'
      }`}
    >
      {/* A layer of its own, so that the words keep their subpixel edges. */}
      <div
        aria-hidden="true"
        className="-z-10 absolute inset-0 rounded-t-lg bg-(--k-snackbar-bg)"
      />
      <p className="min-w-0 flex-1">{said}</p>
      <RoundButton
        svg={doneSvg}
        label={t('markComplete')}
        aria-disabled={locked || undefined}
        onClick={() => !locked && complete.mutate(note.id)}
        className="ml-[5px] flex-none aria-disabled:cursor-not-allowed"
      />
    </div>
  );
}
