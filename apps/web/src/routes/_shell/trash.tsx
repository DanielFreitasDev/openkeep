import deleteSvg from '@material-symbols/svg-700/outlined/delete.svg?raw';
import { LIMITS } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyView } from '../../components/EmptyView.js';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { ConfirmDialog } from '../../components/notes/ConfirmDialog.js';
import { blueWash, textButtonFace } from '../../components/text-button.js';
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
    // Keep's banner row starts 24px under the header and is 36px tall: the
    // notice in Roboto 17 italic, "Esvaziar lixeira" a Google Sans text
    // button 16px after it (measured 2026-12-19).
    <div className="px-3 pt-6 pb-4 md:px-0">
      <div className="mx-auto mb-4 flex min-h-9 max-w-[960px] items-center justify-center gap-4">
        <p className="font-sans text-[17px] text-on-surface italic leading-[normal]">
          {
            // Keep's own week reads "sete dias" in Portuguese; any other
            // retention an instance sets is counted.
            retention === 7 ? t('bannerWeek') : t('banner', { count: retention })
          }
        </p>
        {!isEmpty && (
          <button
            type="button"
            className={`${textButtonFace} ${blueWash} flex-none px-6 text-primary`}
            onClick={() => setConfirmEmpty(true)}
          >
            {t('emptyTrashAction')}
          </button>
        )}
      </div>
      {isEmpty ? (
        <EmptyView svg={deleteSvg} text={t('emptyStateTrash')} loading={isPending} />
      ) : (
        <NotesGrid notes={trashed ?? []} viewMode={settings?.viewMode ?? 'grid'} />
      )}
      <ConfirmDialog
        open={confirmEmpty}
        onOpenChange={setConfirmEmpty}
        text={t('confirmEmptyTrash')}
        confirmLabel={t('emptyTrashAction')}
        onConfirm={() => m.emptyTrash.mutate()}
      />
    </div>
  );
}
