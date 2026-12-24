import { Dialog } from '@base-ui/react/dialog';
import type { FullNote } from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import assignmentSvg from '../../assets/icons/assignment.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useHalfPixelSnap } from '../../hooks/use-half-pixel-snap.js';
import { formatHistoryStamp } from '../../lib/dates.js';
import { downloadNoteMarkdown } from '../../lib/download-markdown.js';
import { noteWritesSettled } from '../../lib/note-queue.js';
import { upsertNote } from '../../lib/note-selectors.js';
import {
  listVersions,
  notesQuery,
  restoreVersion,
  versionDownloadUrl,
} from '../../lib/notes-api.js';
import { Icon } from '../Icon.js';
import { KeepSpinner } from '../KeepSpinner.js';

interface VersionHistoryDialogProps {
  note: FullNote;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A viewer reads the history and downloads it, but does not rewrite the note. */
  canRestore?: boolean;
}

/** How many versions Keep lists at a time. */
const PAGE = 10;

const rowClass = 'flex border-(--k-history-rule) border-b pt-[11px] pb-[13px] last:border-b-0';
const textButton =
  'h-9 flex-none rounded font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)';

/**
 * Keep's version history: a 429px dialog — title and close cross, the line
 * saying versions download as text, then each version's stamp ("Versão
 * atual" on the newest) and author with a blue Download, ten at a time, and
 * "Dispensar". Restoring a version is an OpenKeep extra.
 */
export function VersionHistoryDialog({
  note,
  open,
  onOpenChange,
  canRestore = true,
}: VersionHistoryDialogProps) {
  const { t } = useTranslation('editor');

  // Keep sizes the dialog to its widest line (the subtitle, so English runs
  // narrower than Portuguese), centres it and lands it on a half pixel.
  const snapToHalfPixel = useHalfPixelSnap();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={snapToHalfPixel}
          className="fixed inset-x-0 top-[max(16px,calc((100%-438px)/2+2px))] z-50 mx-auto flex h-[min(438px,calc(100%-32px))] w-max max-w-[calc(100%-32px)] flex-col overflow-hidden rounded-xl bg-(--k-history-bg) shadow-(--elevation-3) outline-none"
        >
          {/* Every block of text sits on its own opaque background, as in
              Keep's dialog: under the popup's shadow, Chrome draws text with
              subpixel antialiasing only where it knows the background is
              opaque. */}
          <div className="flex items-start bg-(--k-history-bg) px-6 pt-[30px]">
            <Dialog.Title className="flex-1 font-display text-(--k-history-text) text-[22px] leading-7">
              {t('versionHistory')}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common:close')}
              data-tooltip={t('common:close')}
              className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full text-(--k-history-text) opacity-54 outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)"
            >
              <Icon svg={closeSvg} size={24} />
            </Dialog.Close>
          </div>
          <p className="mr-10 ml-6 border-(--k-history-rule) border-b bg-(--k-history-bg) pt-2.5 pb-[11px] font-display text-(--k-history-text) text-xs leading-4 tracking-[0.3px]">
            <span className="opacity-71">{t('versionHistoryHint')}</span>
          </p>
          <VersionList note={note} canRestore={canRestore} onRestored={() => onOpenChange(false)} />
          {/* Keep raises the footer over the list instead of ruling it off. */}
          <div className="relative z-10 flex h-12 flex-none items-start justify-end bg-(--k-history-bg) pt-1 pr-3 shadow-(--k-history-footer-shadow)">
            <Dialog.Close className={`${textButton} px-3 text-(--k-history-dismiss)`}>
              {t('dismiss')}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Keep's geometry: 11px over each version and 13px under it (the first sits 4px
 * lower), a 25px stamp line with the clipboard 3px down and the stamp 5px after it,
 * then "Versão atual" and, 5px lower and 5px in, the author. Download is a 36px button
 * level with the stamp.
 */
function VersionList({
  note,
  canRestore,
  onRestored,
}: {
  note: FullNote;
  canRestore: boolean;
  onRestored: () => void;
}) {
  const noteId = note.id;
  const { t, i18n } = useTranslation('editor');
  const extras = useExtras();
  const queryClient = useQueryClient();
  const [listed, setListed] = useState(PAGE);
  const versions = useQuery({
    queryKey: ['versions', noteId],
    // What was just typed is part of the history, so it goes first (Keep waits too).
    queryFn: () => noteWritesSettled(noteId).then(() => listVersions(noteId)),
    // Read anew each time, and "Try again" is a button here.
    gcTime: 0,
    retry: false,
  });
  const rows = versions.data ?? [];

  const restore = async (versionId: string) => {
    const restored = await restoreVersion(noteId, versionId);
    queryClient.setQueryData(notesQuery.queryKey, (old) => upsertNote(old, restored));
    onRestored();
  };

  return (
    <ul
      aria-busy={versions.isFetching}
      className="min-h-0 flex-1 overflow-y-auto bg-(--k-history-bg) bg-local pt-1 pr-10 pb-[3px] pl-6 contain-inline-size"
    >
      {rows.slice(0, listed).map((v) => (
        <li key={v.id} className={`${rowClass} items-start`}>
          <span className="min-w-0 flex-1 pr-6 font-display text-(--k-history-text)">
            <span className="flex items-start text-sm leading-[25px]">
              <Icon
                svg={assignmentSvg}
                size={18}
                className="mt-[3px] flex-none text-(--k-history-text) opacity-87"
              />
              <span className="pl-[5px] tracking-[0.2px]">
                {formatHistoryStamp(v.createdAt, i18n.language)}
              </span>
            </span>
            {v.current && (
              <span className="block text-xs leading-4 tracking-[0.3px] opacity-71">
                {t('currentVersion')}
              </span>
            )}
            <span className="mt-[5px] block truncate pl-[5px] text-xs leading-4 tracking-[0.3px] opacity-71">
              {v.createdByName ?? t('versionAuthorGone')}
            </span>
          </span>
          {v.current ? (
            <button
              type="button"
              className={`${textButton} px-6 text-(--k-history-link)`}
              onClick={() => downloadNoteMarkdown(note)}
            >
              {t('downloadVersionText')}
            </button>
          ) : (
            <a
              href={versionDownloadUrl(noteId, v.id)}
              download
              className={`${textButton} flex items-center px-6 text-(--k-history-link)`}
            >
              {t('downloadVersionText')}
            </a>
          )}
          {extras && canRestore && !v.current && (
            <button
              type="button"
              className={`${textButton} px-6 text-(--k-history-link)`}
              onClick={() => void restore(v.id)}
            >
              {t('restoreVersion')}
            </button>
          )}
        </li>
      ))}
      {versions.isLoading ? (
        <li className={`${rowClass} justify-center`}>
          <span role="status" aria-label={t('common:loading')}>
            <KeepSpinner size={32} className="text-on-surface-variant" />
          </span>
        </li>
      ) : versions.isError ? (
        <li className={`${rowClass} items-center justify-center`}>
          <span role="alert" className="font-display text-(--k-field-problem) text-sm">
            {t('versionsFailed')}
          </span>
          <button
            type="button"
            className={`${textButton} px-6 text-(--k-history-link)`}
            onClick={() => void versions.refetch()}
          >
            {t('versionsRetry')}
          </button>
        </li>
      ) : (
        rows.length > listed && (
          <li className={`${rowClass} justify-center`}>
            <button
              type="button"
              className={`${textButton} px-6 text-(--k-history-link)`}
              onClick={() => setListed(listed + PAGE)}
            >
              {t('versionsMore')}
            </button>
          </li>
        )
      )}
    </ul>
  );
}
