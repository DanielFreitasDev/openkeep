import { type FullNote, labelPathMap } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import type { CardLinks } from '../lib/card-html.js';
import { labelsQuery } from '../lib/labels-api.js';

interface NoteLinks extends CardLinks {
  /** Where a label sits in the tree, as its view's route takes it. */
  labelPath: (labelId: string) => string;
}

const NO_LABELS: NoteLinks = { labels: [], labelPath: () => '', labelHref: () => '' };

/** A note's labels, which its words link to when they are typed as `#label` (Keep). */
export function useCardLinks(note: Pick<FullNote, 'labelIds'>): NoteLinks {
  const { data: labels } = useQuery(labelsQuery);
  const router = useRouter();
  const { labelIds } = note;
  return useMemo(() => {
    const mine = labels?.filter((l) => labelIds.includes(l.id)) ?? [];
    if (!labels || mine.length === 0) return NO_LABELS;
    const paths = labelPathMap(labels);
    const labelPath = (id: string) => paths.get(id) ?? '';
    return {
      labels: mine,
      labelPath,
      labelHref: (id) => {
        const params = { _splat: labelPath(id) };
        return router.history.createHref(router.buildLocation({ to: '/label/$', params }).href);
      },
    };
  }, [labels, labelIds, router]);
}
