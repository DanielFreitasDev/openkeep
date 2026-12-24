import type { FullNote } from '@openkeep/shared';
import { findLabelByPath, labelPath, labelSubtreeIds } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import labelSvg from '../../assets/icons/label-outline.svg?raw';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { Composer } from '../../components/notes/Composer.js';
import { MobileFab } from '../../components/shell/MobileFab.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useNoteSort } from '../../hooks/use-note-sort.js';
import { sayAfterViewChange, viewRenamed } from '../../hooks/use-view-change.js';
import { labelsQuery, mergedLabels } from '../../lib/labels-api.js';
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

/**
 * The view belongs to the label, not to its name: renamed, the address follows
 * it, and merged into another, it goes there. Once the label is gone, or the
 * address never led to one, Keep goes back to Notes and says so.
 */
function useFollowLabel(path: string, labelId: string | undefined, asking: boolean) {
  const { t } = useTranslation('labels');
  const router = useRouter();
  const { data: labels } = useQuery(labelsQuery);
  const seenRef = useRef<{ path: string; id: string } | null>(null);
  useEffect(() => {
    if (labelId) {
      seenRef.current = { path, id: labelId };
      return;
    }
    let id = seenRef.current?.path === path ? seenRef.current.id : undefined;
    while (id && mergedLabels.has(id)) id = mergedLabels.get(id);
    const now = labels?.find((l) => l.id === id);
    if (labels && now) {
      const there = { to: '/label/$', params: { _splat: labelPath(labels, now.id) } } as const;
      viewRenamed(router.state.location.pathname, router.buildLocation(there).pathname);
      void router.navigate({ ...there, replace: true });
      return;
    }
    // The device's own copy can predate a label made elsewhere.
    if (!labels || asking) return;
    sayAfterViewChange(t('labelGone', { name: path }));
    void router.navigate({ to: '/', replace: true });
  }, [path, labelId, labels, asking, router, t]);
}

function LabelView() {
  const { t } = useTranslation('labels');
  const { _splat } = Route.useParams();
  const path = _splat ?? '';
  const { data: labels, fetchStatus } = useQuery(labelsQuery);
  const { data: settings } = useQuery(settingsQuery);
  const label = labels && findLabelByPath(labels, path);
  useFollowLabel(path, label?.id, fetchStatus === 'fetching');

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
  const { data: sections, isPending } = useQuery({ ...notesQuery, select });

  const pinned = sections?.pinned ?? [];
  const others = sections?.others ?? [];
  const archived = sections?.archived ?? [];
  const viewMode = settings?.viewMode ?? 'grid';
  usePublishViewOrder(
    useMemo(() => [...pinned, ...others, ...archived].map((n) => n.id), [pinned, others, archived]),
  );

  // Keep's label view: the composer (what is written here wears the label),
  // then Pinned, Others and Archive with the board's rhythm. Pinned and
  // archived notes always stand under their caption, the others only when
  // pinned ones come before them (MATRIX PAGE-03).
  const groups = [
    { key: 'pinned', notes: pinned, caption: t('notes:pinnedSection') },
    {
      key: 'others',
      notes: others,
      caption: pinned.length > 0 ? t('notes:othersSection') : undefined,
    },
    { key: 'archived', notes: archived, caption: t('notes:archivedSection') },
  ].filter((g) => g.notes.length > 0);

  return (
    <div className="px-3 pt-3 pb-28 md:px-0 md:pt-0 md:pb-4">
      <div className="hidden md:block">
        <Composer defaultLabelIds={label ? [label.id] : undefined} />
      </div>
      <MobileFab labelId={label?.id} />
      {groups.length === 0 ? (
        <EmptyView
          svg={labelSvg}
          text={t('emptyLabelView')}
          loading={isPending}
          afterComposer
          ofLabel
        />
      ) : (
        <div
          className={`mx-auto flex max-w-full flex-col ${
            groups[0]?.caption ? 'pt-8 compact:pt-5' : 'pt-4 compact:pt-3'
          }`}
        >
          {groups.map((g, i) => (
            <div key={g.key} className={i > 0 ? 'mt-[72px] compact:mt-14' : ''}>
              <NotesGrid
                notes={g.notes}
                viewMode={viewMode}
                {...(g.caption && { label: g.caption })}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
