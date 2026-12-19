import type { FullNote } from '@openkeep/shared';
import { useTranslation } from 'react-i18next';
import { formatEdited } from '../../lib/dates.js';

/** Shared with me and not yet opened through Keep's safety question. */
export function isPendingShare(note: Pick<FullNote, 'pendingShareAt' | 'role'>): boolean {
  return Boolean(note.pendingShareAt) && note.role !== 'owner';
}

/**
 * The band Keep lays over the lower part of a note someone just shared with
 * me (SHARE-02, measured 2026-12-19): a dark gradient with the owner's
 * avatar, "Shared from" ("Compartilhada por" in pt-BR — not the same words),
 * the owner's address in bold and the time. Opening the note through the
 * safety question takes it away. Decoration over the card's own open control,
 * so it lets the pointer through; the open control carries its words.
 */
export function SharedFromBand({ note }: { note: FullNote }) {
  const { t, i18n } = useTranslation('sharing');
  if (!isPendingShare(note) || !note.pendingShareAt) return null;
  const owner = note.collaborators.find((c) => c.role === 'owner');
  const email = owner?.email ?? '';
  const time = formatEdited(note.pendingShareAt, i18n.language);
  return (
    // Keep (share-b-board.png): a grey wash rising from the bottom over most
    // of the card; the avatar on its own line, then "Shared from" and the
    // address in bold at 14px, the time at 11px, all 16px from the left.
    <div
      data-shared-from=""
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] flex h-[146px] flex-col justify-end rounded-b-[inherit] bg-[linear-gradient(to_bottom,rgba(60,60,60,0)_0%,rgba(60,60,60,0.82)_38%,rgba(60,60,60,0.88)_100%)] px-4 pb-[14px] text-white"
    >
      <span className="mb-1.5 flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-primary font-medium text-on-primary text-sm ring-2 ring-white">
        {(owner?.name || email).charAt(0).toUpperCase()}
      </span>
      <span className="block font-sans text-sm leading-5">{t('sharedFrom')}</span>
      <span className="block truncate font-bold font-sans text-sm leading-5">{email}</span>
      <span className="mt-1 block font-sans text-[11px] leading-4">{time}</span>
    </div>
  );
}
