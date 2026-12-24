import { Dialog } from '@base-ui/react/dialog';
import type { FullNote } from '@openkeep/shared';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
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
import { dialogBlueButtonClass, dialogFrame, greyWash, textButtonFace } from '../text-button.js';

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

/**
 * Keep's version history: title and close cross, the line saying versions
 * download as text, then each version's stamp ("Versão atual" on the newest)
 * and author with a blue Download, ten at a time, and "Dispensar". Restoring a
 * version is an OpenKeep extra.
 */
export function VersionHistoryDialog({
  note,
  open,
  onOpenChange,
  canRestore = true,
}: VersionHistoryDialogProps) {
  const { t } = useTranslation('editor');

  // Keep sizes the dialog to its widest line (the subtitle, so English runs
  // narrower than Portuguese) up to 565px or the window's edges, centres it 2px
  // low and lands it on a half pixel. The list asks for 295px of height.
  const popupRef = useRef<HTMLDivElement>(null);
  const snapToHalfPixel = useHalfPixelSnap(popupRef);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={snapToHalfPixel}
          // Keep starts on the dialog itself, not on its first button.
          initialFocus={popupRef}
          className="fixed inset-x-0 top-1 bottom-0 z-50 m-auto flex h-fit max-h-[calc(100%-4px)] w-max max-w-[min(565px,100%)] flex-col overflow-hidden rounded-xl bg-(--k-history-bg) shadow-(--elevation-3) outline-none"
        >
          {/* Every block of text sits on its own opaque background, as in
              Keep's dialog: under the popup's shadow, Chrome draws text with
              subpixel antialiasing only where it knows the background is
              opaque. */}
          <div className="flex flex-none items-start bg-(--k-history-bg) px-6 pt-[30px]">
            <Dialog.Title className="flex-1 font-display text-(--k-history-text) text-[22px] leading-7">
              {t('versionHistory')}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common:close')}
              data-tooltip={t('common:close')}
              className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full border border-transparent text-(--k-history-text) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint)"
            >
              <Icon svg={closeSvg} size={24} />
            </Dialog.Close>
          </div>
          {/* Its rule lies over the first pixel of the list. */}
          <p className="-mb-px relative mr-10 ml-6 flex-none border-(--k-history-rule) border-b bg-(--k-history-bg) pt-2.5 pb-[11px] font-display text-(--k-history-text) text-xs leading-4 tracking-[0.3px]">
            <span className="opacity-71">{t('versionHistoryHint')}</span>
          </p>
          <VersionList note={note} canRestore={canRestore} onRestored={() => onOpenChange(false)} />
          {/* Keep raises the footer over the list instead of ruling it off. */}
          <div className="relative z-10 flex h-12 flex-none items-start justify-end bg-(--k-history-bg) pt-1 pr-3 shadow-(--k-history-footer-shadow)">
            <Dialog.Close
              className={`${textButtonFace} ${greyWash} ${dialogFrame} h-9 flex-none px-3 text-(--k-history-dismiss)`}
            >
              {t('dismiss')}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Keep's geometry: 11px over each version and 13px under it (the first sits 5px
 * lower), a 25px stamp line with the clipboard 3px down and the stamp 5px after it,
 * then "Versão atual" and, 5px lower, the author as an item of a list. All that takes
 * 70% of the row at most; Download is a 36px button level with the stamp.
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
    queryFn: async () => {
      // Without a connection neither the note's writes nor the list would come.
      if (!onlineManager.isOnline()) throw new Error('offline');
      // What was just typed is part of the history, so it goes first (Keep waits too).
      await noteWritesSettled(noteId);
      return listVersions(noteId);
    },
    // Asked for offline too, to say that it cannot be read instead of nothing.
    networkMode: 'always',
    refetchOnReconnect: true,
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
      className="min-h-0 flex-[1_1_295px] overflow-y-scroll bg-(--k-history-bg) bg-local px-6 pt-[5px] pb-[2px]"
    >
      {rows.slice(0, listed).map((v) => (
        <li key={v.id} className={`${rowClass} items-start`}>
          <div className="max-w-[70%] flex-[1_0_auto] overflow-hidden pr-6 font-display text-(--k-history-text)">
            <div className="flex items-start text-sm leading-[25px]">
              <Icon
                svg={assignmentSvg}
                size={18}
                className="mt-[3px] flex-none text-(--k-history-text) opacity-87"
              />
              <span className="truncate pl-[5px] tracking-[0.2px]">
                {formatHistoryStamp(v.createdAt, i18n.language)}
              </span>
            </div>
            {v.current && (
              <div className="truncate text-xs leading-4 tracking-[0.3px] opacity-71">
                {t('currentVersion')}
              </div>
            )}
            <ul className="list-inside list-disc pt-[5px]">
              <li className="truncate pl-[5px] text-xs leading-4 tracking-[0.2px]">
                {v.createdByName ?? t('versionAuthorGone')}
              </li>
            </ul>
          </div>
          {v.current ? (
            <button
              type="button"
              className={`${dialogBlueButtonClass} flex-none`}
              onClick={() => downloadNoteMarkdown(note)}
            >
              {t('downloadVersionText')}
            </button>
          ) : (
            <a
              href={versionDownloadUrl(noteId, v.id)}
              download
              className={`${dialogBlueButtonClass} h-9 flex-none`}
            >
              {t('downloadVersionText')}
            </a>
          )}
          {extras && canRestore && !v.current && (
            <button
              type="button"
              className={`${dialogBlueButtonClass} flex-none`}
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
            className={`${dialogBlueButtonClass} flex-none`}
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
              className={`${dialogBlueButtonClass} flex-none`}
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
