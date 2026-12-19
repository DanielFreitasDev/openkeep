import labelSvg from '@material-symbols/svg-700/outlined/label.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { findLabelByPath, labelSubtreeIds } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { Composer } from '../../components/notes/Composer.js';
import { MobileFab } from '../../components/shell/MobileFab.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useNoteSort } from '../../hooks/use-note-sort.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { selectByLabels } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';

/**
 * A splat, not a `$labelName`: the path IS the identifier now, and it carries
 * as many segments as the label has ancestors (`/label/Work/Clients/ACME`).
 */
export const Route = createFileRoute('/_shell/label/$')({
  component: LabelView,
});

/** Shared so the "no such label" result keeps a stable identity. */
const EMPTY_SECTIONS = { pinned: [], others: [], archived: [] };
const NO_IDS: string[] = [];

function LabelView() {
  const { t } = useTranslation('labels');
  const { _splat } = Route.useParams();
  const { data: labels } = useQuery(labelsQuery);
  const { data: settings } = useQuery(settingsQuery);
  const label = labels && findLabelByPath(labels, _splat ?? '');

  /**
   * A folder answers for its contents: the view filters by the label AND
   * everything nested under it, which is the whole reason to nest.
   */
  const labelIds = useMemo(
    () => (labels && label ? labelSubtreeIds(labels, label.id) : NO_IDS),
    [labels, label],
  );

  // Stable identity: an inline select re-filters the whole corpus on every
  // render instead of only when the label changes.
  const noteSort = useNoteSort();
  const select = useCallback(
    (notes: FullNote[]) =>
      labelIds.length > 0 ? selectByLabels(notes, labelIds, noteSort) : EMPTY_SECTIONS,
    [labelIds, noteSort],
  );
  const { data: sections } = useQuery({ ...notesQuery, select });

  const pinned = sections?.pinned ?? [];
  const others = sections?.others ?? [];
  const archived = sections?.archived ?? [];
  const viewMode = settings?.viewMode ?? 'grid';
  const compact = useKeepCompact();
  usePublishViewOrder(
    useMemo(() => [...pinned, ...others, ...archived].map((n) => n.id), [pinned, others, archived]),
  );

  const groups = [
    { key: 'pinned', notes: pinned, caption: t('notes:pinnedSection') },
    { key: 'others', notes: others, caption: t('notes:othersSection') },
    { key: 'archived', notes: archived, caption: t('notes:archivedSection') },
  ].filter((g) => g.notes.length > 0);

  // Keep's label view: the composer (what is written here wears the label),
  // then Pinned, Others and Archived with the board's rhythm — captions only
  // once there is more than one group.
  return (
    <div className="px-3 pt-3 pb-28 md:px-0 md:pt-0 md:pb-4">
      <div className="hidden md:block">
        <Composer defaultLabelIds={label ? [label.id] : undefined} />
      </div>
      <MobileFab labelId={label?.id} />
      {groups.length === 0 ? (
        <EmptyView svg={labelSvg} text={t('emptyLabelView')} afterComposer />
      ) : (
        <div
          className={`mx-auto flex max-w-full flex-col ${
            groups.length > 1 ? (compact ? 'pt-3' : 'pt-8') : 'pt-4'
          }`}
        >
          {groups.map((g, i) => (
            <div key={g.key} className={i > 0 ? (compact ? 'mt-14' : 'mt-[72px]') : ''}>
              <NotesGrid
                notes={g.notes}
                viewMode={viewMode}
                {...(groups.length > 1 && { label: g.caption })}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
