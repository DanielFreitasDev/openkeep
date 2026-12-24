import type { FullNote, LinkPreview } from '@openkeep/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { fetchLinkPreview } from '../lib/attachments-api.js';
import { notePreviewUrls } from '../lib/note-selectors.js';
import { settingsQuery } from '../lib/queries.js';
import { useSettled } from './use-settled.js';

/** An address being typed is asked about once it has been left alone this long. */
const SETTLE_MS = 1000;

/**
 * The previews of these addresses, in order, each under the address as the
 * note writes it: `known` came with the note, the rest are asked for and
 * appear as the server gets them. One it could not read has none.
 */
export function useLinkPreviews(urls: string[], known: LinkPreview[] = []): LinkPreview[] {
  const { data: settings } = useQuery(settingsQuery);
  const off = settings?.richLinkPreviews === false;
  const byUrl = new Map(known.map((preview) => [preview.url, preview]));
  const missing = off ? [] : urls.filter((url) => !byUrl.has(url));
  // No address holds a line break.
  const asked = useSettled(missing.join('\n'), SETTLE_MS).split('\n').filter(Boolean);
  const answers = useQueries({
    queries: asked.map((url) => ({
      queryKey: ['linkPreview', url],
      queryFn: () => fetchLinkPreview(url),
      staleTime: 60 * 60 * 1000,
      refetchInterval: (q: { state: { data?: LinkPreview } }) =>
        q.state.data?.status === 'pending' ? 2500 : (false as const),
    })),
  });
  if (off) return [];
  asked.forEach((url, i) => {
    const answer = answers[i]?.data;
    if (answer?.status === 'ok') byUrl.set(url, { ...answer, url });
  });
  return urls.flatMap((url) => byUrl.get(url) ?? []);
}

export const useNoteLinkPreviews = (note: FullNote) =>
  useLinkPreviews(notePreviewUrls(note), note.linkPreviews);
