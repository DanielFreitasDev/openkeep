import { LIMITS } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import deleteSvg from '../../assets/icons/trash-nav.svg?raw';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { ConfirmDialog } from '../../components/notes/ConfirmDialog.js';
import { blueButtonClass } from '../../components/text-button.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useNoteMutations } from '../../hooks/use-note-mutations.js';
import { selectTrashed } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { metaQuery, settingsQuery } from '../../lib/queries.js';

export const Route = createFileRoute('/_shell/trash')({
  component: TrashView,
});

function TrashView() {
  const { t } = useTranslation('trash');
  const { data: trashed, isPending } = useQuery({ ...notesQuery, select: selectTrashed });
  const { data: settings } = useQuery(settingsQuery);
  // The instance decides how long the Trash holds; the banner must not promise 7.
  const { data: meta } = useQuery(metaQuery);
  const retention = meta?.trashRetentionDays ?? LIMITS.trashRetentionDays;
  const m = useNoteMutations();
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  usePublishViewOrder(useMemo(() => (trashed ?? []).map((n) => n.id), [trashed]));

  const isEmpty = (trashed?.length ?? 0) === 0;

  return (
    // Keep's notice: 24px under the header, in Roboto 17 italic, with "Esvaziar
    // lixeira" 16px after it while there is something to empty. In a narrow
    // window the notice wraps and the button is cut short (measured 2026-12-23).
    <div className="px-3 pb-4 md:px-0">
      <div className="flex items-center justify-center pt-6 pb-2">
        <p className="text-center font-sans text-[17px] text-on-surface italic leading-[normal]">
          {
            // Keep's own week reads "sete dias" in Portuguese; any other
            // retention an instance sets is counted.
            retention === 7 ? t('bannerWeek') : t('banner', { count: retention })
          }
        </p>
        {!isEmpty && (
          <button
            type="button"
            className={`${blueButtonClass} ml-4 min-w-0 truncate`}
            onClick={() => setConfirmEmpty(true)}
          >
            {t('emptyTrashAction')}
          </button>
        )}
      </div>
      {isEmpty ? (
        <EmptyView svg={deleteSvg} text={t('emptyStateTrash')} loading={isPending} />
      ) : (
        <div className="pt-4 compact:pt-3">
          <NotesGrid notes={trashed ?? []} viewMode={settings?.viewMode ?? 'grid'} />
        </div>
      )}
      <ConfirmDialog
        open={confirmEmpty}
        onOpenChange={setConfirmEmpty}
        text={t('confirmEmptyTrash')}
        confirmLabel={t('emptyTrashAction')}
        onConfirm={() => m.emptyTrash.mutate({ ids: (trashed ?? []).map((n) => n.id) })}
      />
    </div>
  );
}
