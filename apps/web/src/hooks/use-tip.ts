import type { FullNote, TipId } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { notesQuery } from '../lib/notes-api.js';
import { patchSettings, settingsQuery } from '../lib/queries.js';

/** Puts one of Keep's one-time tips away for good (settings.dismissedTips roams with the account). */
export function useDismissTip(): (id: TipId) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (dismissedTips: TipId[]) => patchSettings({ dismissedTips }),
    onMutate: (dismissedTips) =>
      queryClient.setQueryData(settingsQuery.queryKey, (old) =>
        old ? { ...old, dismissedTips } : old,
      ),
  });
  return useCallback(
    (id: TipId) => {
      const current = queryClient.getQueryData(settingsQuery.queryKey)?.dismissedTips;
      if (current && !current.includes(id)) mutate([...current, id]);
    },
    [queryClient, mutate],
  );
}

/**
 * One of Keep's one-time tips: shown until it is dismissed on this account.
 * Hidden until the settings have loaded, so a dismissed tip never flashes in.
 */
export function useTip(id: TipId): { shown: boolean; dismiss: () => void } {
  const { data: settings } = useQuery(settingsQuery);
  const dismissTip = useDismissTip();
  const dismiss = useCallback(() => dismissTip(id), [dismissTip, id]);
  return { shown: settings !== undefined && !settings.dismissedTips.includes(id), dismiss };
}

/**
 * Keep offers the dark-theme card only to an account that has never turned
 * the dark theme on, so turning it on, from anywhere, retires the card.
 */
export function useRetireDarkPromo(dark: boolean): void {
  const { shown, dismiss } = useTip('dark-theme-promo');
  useEffect(() => {
    if (dark && shown) dismiss();
  }, [dark, shown, dismiss]);
}

const hasPinnedNote = (notes: FullNote[]) =>
  notes.some((n) => n.pinned && !n.archived && n.trashedAt === null);

/** The tip about pinning is for an account that never did: pinning anything retires it (Keep). */
export function useRetirePinTip(): void {
  const { shown, dismiss } = useTip('pin-notes');
  const { data: anyPinned } = useQuery({ ...notesQuery, select: hasPinnedNote });
  useEffect(() => {
    if (anyPinned && shown) dismiss();
  }, [anyPinned, shown, dismiss]);
}

/** The tips Keep gives as a band inside an open note or the composer. */
export type BandTipId = Exclude<TipId, 'dark-theme-promo' | 'drawing-space'>;

/** How long a different band waits after the last one went. */
const NEXT_BAND_MS = 60 * 60_000;

/** The page's band, in whichever editor. As on Keep, a reload starts over. */
const band = { owner: null as symbol | null, last: null as BandTipId | null, goneAt: 0 };

function letGo(owner: symbol) {
  if (band.owner !== owner) return;
  band.owner = null;
  band.goneAt = Date.now();
}

/**
 * The tip band of one editor, by Keep's rule (its script, 2026-12-22): one band
 * at a time in the whole page, and a different one only an hour after the last
 * went, so that tips never pile up; the same one may come back at once, in the
 * next note opened. Once up it stays until "Got it", or until its editor goes.
 */
export function useTipBand(open = true) {
  const queryClient = useQueryClient();
  const [self] = useState(() => Symbol('tip band'));
  const [tip, setTip] = useState<BandTipId | null>(null);
  if (!open && tip !== null) setTip(null);

  useLayoutEffect(() => {
    if (tip) band.owner = self;
    return () => letGo(self);
  }, [tip, self]);

  /** Brings up the first of these that this account has not put away, if its turn has come. */
  const raise = useCallback(
    (...ids: BandTipId[]) => {
      const dismissed = queryClient.getQueryData(settingsQuery.queryKey)?.dismissedTips;
      const id = dismissed && ids.find((i) => !dismissed.includes(i));
      if (!id || band.owner) return;
      if (id !== band.last && Date.now() - band.goneAt < NEXT_BAND_MS) return;
      band.owner = self;
      band.last = id;
      setTip(id);
    },
    [queryClient, self],
  );
  const lower = useCallback(() => setTip(null), []);
  return { tip, raise, lower };
}
