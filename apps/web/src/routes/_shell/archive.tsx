import archiveSvg from '@material-symbols/svg-700/outlined/archive.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useNoteSort } from '../../hooks/use-note-sort.js';
import { selectArchived } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';

export const Route = createFileRoute('/_shell/archive')({
  component: ArchiveView,
});

function ArchiveView() {
  const { t } = useTranslation('notes');
  const { data: settings } = useQuery(settingsQuery);
  const noteSort = useNoteSort();
  const select = useCallback((notes: FullNote[]) => selectArchived(notes, noteSort), [noteSort]);
  const { data: archived, isSuccess } = useQuery({ ...notesQuery, select });
  usePublishViewOrder(useMemo(() => (archived ?? []).map((n) => n.id), [archived]));

  if (isSuccess && archived.length === 0) {
    return <EmptyView svg={archiveSvg} text={t('emptyStateArchive')} />;
  }
  return (
    <div className="px-3 py-4 md:px-0 md:py-8">
      <NotesGrid notes={archived ?? []} viewMode={settings?.viewMode ?? 'grid'} />
    </div>
  );
}
