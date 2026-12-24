import calendarMonthSvg from '@material-symbols/svg-700/outlined/calendar_month.svg?raw';
import viewListSvg from '@material-symbols/svg-700/outlined/view_list.svg?raw';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import notificationsSvg from '../../assets/icons/bell.svg?raw';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { Icon } from '../../components/Icon.js';
import { Composer } from '../../components/notes/Composer.js';
import { RemindersCalendar } from '../../components/reminders/RemindersCalendar.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useExtras } from '../../hooks/use-extras.js';
import { type RemindersView, useRemindersView } from '../../hooks/use-reminders-view.js';
import { selectReminders } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { remindersPageDefault } from '../../lib/reminder-defaults.js';

export const Route = createFileRoute('/_shell/reminders')({
  component: RemindersPage,
});

const NO_NOTES: string[] = [];

/**
 * Keep's Reminders page is the list. The calendar is an OpenKeep extra: with
 * the extras off nothing here changes, and a view chosen earlier is ignored.
 */
function RemindersPage() {
  const extras = useExtras();
  const [view, setView] = useRemindersView();
  if (!extras) return <RemindersList />;
  return (
    <div>
      <ViewSwitch view={view} onChange={setView} />
      {view === 'calendar' ? <CalendarPage /> : <RemindersList />}
    </div>
  );
}

function ViewSwitch({
  view,
  onChange,
}: {
  view: RemindersView;
  onChange: (view: RemindersView) => void;
}) {
  const { t } = useTranslation('reminders');
  const options: { value: RemindersView; svg: string; label: string }[] = [
    { value: 'list', svg: viewListSvg, label: t('viewList') },
    { value: 'calendar', svg: calendarMonthSvg, label: t('viewCalendar') },
  ];
  return (
    <div className="flex justify-end px-3 pt-2 md:px-4">
      {/* biome-ignore lint/a11y/useSemanticElements: a pair of toggle buttons, not a form fieldset */}
      <div
        role="group"
        aria-label={t('viewSwitch')}
        className="inline-flex overflow-hidden rounded-full border border-outline-variant"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={view === o.value}
            onClick={() => onChange(o.value)}
            className={`inline-flex h-9 items-center gap-1.5 px-3.5 font-medium text-[0.875rem] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) ${
              view === o.value
                ? 'bg-accent-container text-on-surface'
                : 'text-on-surface-variant hover:bg-(--surface-hover)'
            }`}
          >
            <Icon svg={o.svg} size={18} />
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function CalendarPage() {
  // The cards are not on screen: j/k and Ctrl+A must not reach for them.
  usePublishViewOrder(NO_NOTES);
  return (
    <div className="px-3 pb-4 md:px-4">
      <RemindersCalendar />
    </div>
  );
}

function RemindersList() {
  const { t } = useTranslation('reminders');
  const { data: withReminders, isPending } = useQuery({
    ...notesQuery,
    select: selectReminders,
  });
  const { data: settings } = useQuery(settingsQuery);
  usePublishViewOrder(useMemo(() => (withReminders ?? []).map((n) => n.id), [withReminders]));

  const empty = (withReminders?.length ?? 0) === 0;
  // Keep offers the composer here too; what is started here starts with a
  // reminder.
  return (
    <div className="px-3 pb-4 md:px-0">
      <div className="hidden md:block">
        <Composer defaultReminder={() => remindersPageDefault(new Date())} />
      </div>
      {empty ? (
        <EmptyView
          svg={notificationsSvg}
          text={t('emptyState')}
          loading={isPending}
          afterComposer
        />
      ) : (
        <div className="pt-4 compact:pt-3">
          <NotesGrid
            notes={withReminders ?? []}
            viewMode={settings?.viewMode ?? 'grid'}
            onRemindersPage
          />
        </div>
      )}
    </div>
  );
}
