import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useTip } from '../../hooks/use-tip.js';
import { notesQuery } from '../../lib/notes-api.js';
import { TipBand } from './TipBand.js';

const hasPinnedNote = (notes: FullNote[]) =>
  notes.some((n) => n.pinned && !n.archived && n.trashedAt === null);

/**
 * Keep's one-time band atop an open text note: "Pin your important notes to
 * the top." with "Got it" (seen on keep.google.com in English, 2026-12-19).
 * The trigger is inferred, not measured: Keep showed it on an unpinned text
 * note of an account with no pinned note, and not on an account that had one.
 */
export function PinTip({ note }: { note: FullNote }) {
  const { t } = useTranslation('editor');
  const tip = useTip('pin-notes');
  const { data: anyPinned } = useQuery({ ...notesQuery, select: hasPinnedNote });
  if (!tip.shown || note.pinned || anyPinned !== false) return null;
  return <TipBand edge="top" text={t('tipPin')} onDismiss={tip.dismiss} />;
}
