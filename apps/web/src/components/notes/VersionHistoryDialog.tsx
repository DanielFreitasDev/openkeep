import { Dialog } from '@base-ui/react/dialog';
import assignmentSvg from '@material-symbols/svg-700/outlined/assignment.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { formatHistoryStamp } from '../../lib/dates.js';
import { downloadNoteMarkdown } from '../../lib/download-markdown.js';
import { upsertNote } from '../../lib/note-selectors.js';
import {
  listVersions,
  notesQuery,
  restoreVersion,
  versionDownloadUrl,
} from '../../lib/notes-api.js';
import { sessionQuery } from '../../lib/queries.js';
import { Icon } from '../Icon.js';

interface VersionHistoryDialogProps {
  note: FullNote;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A viewer reads the history and downloads it, but does not rewrite the note. */
  canRestore?: boolean;
}

/**
 * Keep's version history: a 429px dialog — title and close cross, the line
 * saying versions download as text, then each version's stamp ("Versão
 * atual" on the newest) and author with a blue Download, and "Dispensar".
 * Restoring a version is an OpenKeep extra.
 */
export function VersionHistoryDialog({
  note,
  open,
  onOpenChange,
  canRestore = true,
}: VersionHistoryDialogProps) {
  const noteId = note.id;
  const collaborators = note.collaborators;
  const { t, i18n } = useTranslation('editor');
  const extras = useExtras();
  const queryClient = useQueryClient();
  const { data: session } = useQuery(sessionQuery);
  const { data: versions, isLoading } = useQuery({
    queryKey: ['versions', noteId],
    queryFn: () => listVersions(noteId),
    enabled: open,
  });

  const restore = async (versionId: string) => {
    const note = await restoreVersion(noteId, versionId);
    queryClient.setQueryData(notesQuery.queryKey, (old) => upsertNote(old, note));
    await queryClient.invalidateQueries({ queryKey: ['versions', noteId] });
    onOpenChange(false);
  };

  const authorOf = (userId: string | null) => {
    if (!userId) return '';
    const member = collaborators.find((c) => c.userId === userId);
    if (member) return member.name || member.email;
    return session?.user.id === userId ? session.user.name : '';
  };

  // Keep lists the note as it is now first ("Versão atual"); OpenKeep's
  // server keeps the states from before each editing session after it.
  const sharedWithOthers = collaborators.filter((c) => c.role !== 'owner').length > 0;
  const rows = [
    {
      key: 'current',
      at: note.updatedAt,
      // Unshared, the last editor can only be you.
      author: sharedWithOthers ? '' : (session?.user.name ?? ''),
      current: true,
      versionId: null as string | null,
    },
    ...(versions ?? []).map((v) => ({
      key: v.id,
      at: v.createdAt,
      author: authorOf(v.createdBy),
      current: false,
      versionId: v.id as string | null,
    })),
  ];

  const textButton =
    'h-9 flex-none rounded px-6 font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup className="fixed top-[max(16px,calc((100%-438px)/2+2px))] left-[round(calc((100%-min(429px,100%-32px))/2),1px)] z-50 flex h-[min(438px,calc(100%-32px))] w-[min(429px,calc(100%-32px))] flex-col rounded-xl bg-(--k-dialog-bg) shadow-(--elevation-3) outline-none">
          <div className="flex items-start px-6 pt-[30px]">
            <Dialog.Title className="flex-1 font-display text-(--k-history-text) text-[22px] leading-7">
              {t('versionHistory')}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common:close')}
              data-tooltip={t('common:close')}
              className="-mr-px flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full text-(--k-history-text) opacity-54 outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)"
            >
              <Icon svg={closeSvg} size={18} />
            </Dialog.Close>
          </div>
          <p className="mr-10 ml-6 border-(--k-history-rule) border-b pt-2.5 pb-4 font-display text-(--k-history-text)/71 text-xs leading-4 tracking-[0.3px]">
            {t('versionHistoryHint')}
          </p>
          <ul className="min-h-0 flex-1 overflow-y-auto pr-10 pl-6">
            {isLoading && <li className="py-6 text-(--k-history-text) text-sm">…</li>}
            {!isLoading &&
              rows.map((v) => (
                <li
                  key={v.key}
                  className="flex items-start border-(--k-history-rule) border-b pt-[9px] pb-[15px] last:border-b-0"
                >
                  <span className="min-w-0 flex-1 font-display text-(--k-history-text)">
                    <span className="flex items-center text-sm leading-5">
                      <Icon
                        svg={assignmentSvg}
                        size={18}
                        className="flex-none text-(--k-history-icon)"
                      />
                      {formatHistoryStamp(v.at, i18n.language)}
                    </span>
                    {v.current && (
                      <span className="mt-1.5 block text-xs leading-4">{t('currentVersion')}</span>
                    )}
                    {v.author && (
                      <span className="mt-1 block truncate text-xs leading-4">{v.author}</span>
                    )}
                  </span>
                  {v.versionId ? (
                    <a
                      href={versionDownloadUrl(noteId, v.versionId)}
                      download
                      className={`${textButton} -my-2 mr-[25px] flex items-center text-(--k-history-link)`}
                    >
                      {t('downloadVersionText')}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className={`${textButton} -my-2 mr-[25px] text-(--k-history-link)`}
                      onClick={() => downloadNoteMarkdown(note)}
                    >
                      {t('downloadVersionText')}
                    </button>
                  )}
                  {extras && canRestore && v.versionId && (
                    <button
                      type="button"
                      className={`${textButton} -my-2 text-(--k-history-link)`}
                      onClick={() => void restore(v.versionId as string)}
                    >
                      {t('restoreVersion')}
                    </button>
                  )}
                </li>
              ))}
          </ul>
          <div className="flex justify-end border-(--k-history-rule) border-t px-[13px] pt-2 pb-[17px]">
            <Dialog.Close className={`${textButton} text-(--k-history-dismiss)`}>
              {t('dismiss')}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
