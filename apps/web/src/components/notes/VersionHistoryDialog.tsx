import { Dialog } from '@base-ui/react/dialog';
import type { FullNote } from '@openkeep/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import assignmentSvg from '../../assets/icons/assignment.svg?raw';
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

  // Keep sizes the dialog to its widest line (the subtitle, so English runs
  // narrower than Portuguese), centres it and lands it on a half pixel. The
  // text then rasterizes exactly as Keep's does.
  const snapToHalfPixel = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const snap = () => {
      el.style.translate = '';
      const x = el.getBoundingClientRect().x;
      el.style.translate = `${Math.round(x * 2) / 2 - x}px 0`;
    };
    snap();
    const observer = new ResizeObserver(snap);
    observer.observe(el);
    window.addEventListener('resize', snap);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', snap);
    };
  }, []);

  const textButton =
    'h-9 flex-none rounded font-display font-medium text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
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
          {/* Keep's geometry: 11px over each version and 13px under it (the
              first sits 4px lower), a 25px stamp line with the clipboard 3px
              down and the stamp 5px after it, then "Versão atual" and, 5px
              lower and 5px in, the author. Download is a 36px button level
              with the stamp. */}
          <ul className="min-h-0 flex-1 overflow-y-auto bg-(--k-history-bg) bg-local pt-1 pr-10 pl-6 contain-inline-size">
            {isLoading && <li className="py-6 text-(--k-history-text) text-sm">…</li>}
            {!isLoading &&
              rows.map((v) => (
                <li
                  key={v.key}
                  className="flex items-start border-(--k-history-rule) border-b pt-[11px] pb-[13px] last:border-b-0"
                >
                  <span className="min-w-0 flex-1 pr-6 font-display text-(--k-history-text)">
                    <span className="flex items-start text-sm leading-[25px]">
                      <Icon
                        svg={assignmentSvg}
                        size={18}
                        className="mt-[3px] flex-none text-(--k-history-text) opacity-87"
                      />
                      <span className="pl-[5px] tracking-[0.2px]">
                        {formatHistoryStamp(v.at, i18n.language)}
                      </span>
                    </span>
                    {v.current && (
                      <span className="block text-xs leading-4 tracking-[0.3px] opacity-71">
                        {t('currentVersion')}
                      </span>
                    )}
                    {v.author && (
                      <span className="mt-[5px] block truncate pl-[5px] text-xs leading-4 tracking-[0.3px] opacity-71">
                        {v.author}
                      </span>
                    )}
                  </span>
                  {v.versionId ? (
                    <a
                      href={versionDownloadUrl(noteId, v.versionId)}
                      download
                      className={`${textButton} flex items-center px-6 text-(--k-history-link)`}
                    >
                      {t('downloadVersionText')}
                    </a>
                  ) : (
                    <button
                      type="button"
                      className={`${textButton} px-6 text-(--k-history-link)`}
                      onClick={() => downloadNoteMarkdown(note)}
                    >
                      {t('downloadVersionText')}
                    </button>
                  )}
                  {extras && canRestore && v.versionId && (
                    <button
                      type="button"
                      className={`${textButton} px-6 text-(--k-history-link)`}
                      onClick={() => void restore(v.versionId as string)}
                    >
                      {t('restoreVersion')}
                    </button>
                  )}
                </li>
              ))}
          </ul>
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
