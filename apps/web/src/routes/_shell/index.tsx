import lightbulbSvg from '@material-symbols/svg-700/outlined/lightbulb.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { Composer } from '../../components/notes/Composer.js';
import { DarkThemePromo } from '../../components/notes/DarkThemePromo.js';
import { MobileFab } from '../../components/shell/MobileFab.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useNoteSort } from '../../hooks/use-note-sort.js';
import { useTip } from '../../hooks/use-tip.js';
import { selectMain } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { isDarkEffective, useUiStore } from '../../stores/ui.js';

export const Route = createFileRoute('/_shell/')({
  component: NotesView,
});

function NotesView() {
  const { t } = useTranslation('notes');
  const { data: settings } = useQuery(settingsQuery);
  const compact = useKeepCompact();
  const viewMode = settings?.viewMode ?? 'grid';
  const noteSort = useNoteSort();

  // Stable identity, or react-query re-sorts the corpus on every render.
  const select = useCallback((notes: FullNote[]) => selectMain(notes, noteSort), [noteSort]);
  const { data: notes, isPending } = useQuery({ ...notesQuery, select });

  const pinned = notes?.pinned ?? [];
  const others = notes?.others ?? [];
  const isEmpty = pinned.length === 0 && others.length === 0;
  usePublishViewOrder(useMemo(() => [...pinned, ...others].map((n) => n.id), [pinned, others]));

  // Keep's dark-theme card, for an account that has not turned it on yet.
  const promo = useTip('dark-theme-promo');
  const dark = useUiStore((s) => isDarkEffective(s.theme));
  const promoCard = promo.shown && !dark ? <DarkThemePromo onDismiss={promo.dismiss} /> : undefined;

  return (
    <div className="px-3 pt-3 pb-28 md:px-0 md:pt-0 md:pb-4">
      {/* Mobile creates through the FAB instead (Keep-app layout). */}
      <div className="hidden md:block">
        <Composer />
      </div>
      <MobileFab />
      {isEmpty ? (
        <EmptyView
          svg={lightbulbSvg}
          text={t('emptyStateNotes')}
          loading={isPending}
          afterComposer
        />
      ) : (
        // Keep's rhythm under the composer: 32px down to "PINNED" (16 when
        // there is no caption), and 72px from the pinned cards to "OTHERS";
        // 12px and 56px below 600px.
        <div
          // The dark-theme card sits first: 32px under the composer (20 below
          // 600px), of which the composer's own margin gives 16; then 24px
          // down to the sections.
          className={`mx-auto flex max-w-full flex-col ${
            promoCard
              ? compact
                ? 'pt-1'
                : 'pt-4'
              : pinned.length > 0
                ? compact
                  ? 'pt-3'
                  : 'pt-8'
                : 'pt-4'
          }`}
        >
          {pinned.length > 0 && (
            <NotesGrid
              notes={pinned}
              viewMode={viewMode}
              lead={promoCard}
              label={t('pinnedSection')}
              {...(noteSort === 'manual' && { dndSection: 'pinned' as const })}
            />
          )}
          <div
            className={
              pinned.length > 0 && others.length > 0 ? (compact ? 'mt-14' : 'mt-[72px]') : ''
            }
          >
            <NotesGrid
              notes={others}
              viewMode={viewMode}
              lead={pinned.length > 0 ? undefined : promoCard}
              {...(pinned.length > 0 && others.length > 0 && { label: t('othersSection') })}
              {...(noteSort === 'manual' && { dndSection: 'others' as const })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
