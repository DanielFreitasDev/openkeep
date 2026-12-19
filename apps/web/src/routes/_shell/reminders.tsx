import notificationsSvg from '@material-symbols/svg-700/outlined/notifications.svg?raw';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { Composer } from '../../components/notes/Composer.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { selectReminders } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { remindersPageDefault } from '../../lib/reminder-defaults.js';

export const Route = createFileRoute('/_shell/reminders')({
  component: RemindersView,
});

function RemindersView() {
  const { t } = useTranslation('reminders');
  const { data: withReminders, isSuccess } = useQuery({
    ...notesQuery,
    select: selectReminders,
  });
  const { data: settings } = useQuery(settingsQuery);
  usePublishViewOrder(useMemo(() => (withReminders ?? []).map((n) => n.id), [withReminders]));

  const empty = isSuccess && (withReminders?.length ?? 0) === 0;
  // Keep offers the composer here too; what is started here starts with a
  // reminder.
  return (
    <div className="px-3 pb-4 md:px-0">
      <div className="hidden md:block">
        <Composer defaultReminder={() => remindersPageDefault(new Date())} />
      </div>
      {empty ? (
        <EmptyView svg={notificationsSvg} text={t('emptyState')} afterComposer />
      ) : (
        <div className="pt-4">
          <NotesGrid notes={withReminders ?? []} viewMode={settings?.viewMode ?? 'grid'} />
        </div>
      )}
    </div>
  );
}
