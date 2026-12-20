import type { FullNote } from '@openkeep/shared';
import { useTranslation } from 'react-i18next';
import { formatEdited } from '../../lib/dates.js';

/** Shared with me and not yet opened through Keep's safety question. */
export function isPendingShare(note: Pick<FullNote, 'pendingShareAt' | 'role'>): boolean {
  return Boolean(note.pendingShareAt) && note.role !== 'owner';
}

/**
 * The band Keep lays over a note someone just shared with me (SHARE-02,
 * measured 2026-12-19 in English and pt-BR): over the whole card, a wash
 * clear for its first 10%, then darkening to 75% #202124 at half height; at
 * its foot, 45px up and 15px in, the owner's avatar (30px, 2px white rim),
 * "Shared from" ("Compartilhada por" in pt-BR — not the same words), the
 * owner's address in bold, both Roboto 15px, and the time at 11px, 3px apart.
 * The card is at least 180px tall meanwhile. Opening the note through the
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
    <div
      data-shared-from=""
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 -top-[2px] bottom-0 z-[5] flex flex-col justify-end rounded-b-[inherit] bg-[linear-gradient(rgba(255,255,255,0)_0%,rgba(255,255,255,0)_10%,rgba(32,33,36,0.75)_50%,rgba(32,33,36,0.75)_100%)] px-[15px] pt-[15px] pb-[45px] font-sans text-[15px] text-white leading-[normal]"
    >
      {/* OpenKeep has no profile photos: the owner's initial stands in. */}
      <span className="mr-1 flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full border-2 border-white bg-primary font-medium text-on-primary text-sm shadow-[0_1px_1px_1px_rgba(0,0,0,0.1)]">
        {(owner?.name || email).charAt(0).toUpperCase()}
      </span>
      {/* Keep's words here are greyscale; an opacity just under 1 makes Chrome
          draw them so without a compositing layer, which would also turn the
          text of every card painted after this one greyscale. */}
      <span className="mt-[3px] block opacity-[0.999]">{t('sharedFrom')}</span>
      <span className="mt-[3px] block truncate font-bold opacity-[0.999]">{email}</span>
      <span className="mt-[3px] block text-[11px] opacity-[0.999]">{time}</span>
    </div>
  );
}
