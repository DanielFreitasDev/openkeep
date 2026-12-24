import type { Label } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { labelsQuery } from '../lib/labels-api.js';
import { useExtras } from './use-extras.js';

/**
 * The labels for a list: Keep's go from A to Z wherever they are listed (its
 * script, 2026-12-22); the manual order is an OpenKeep extra. Equal positions
 * leave the shared sort to the names.
 */
export function useOrderedLabels(): Label[] | undefined {
  const { data: labels } = useQuery(labelsQuery);
  const extras = useExtras();
  return useMemo(
    () => (extras ? labels : labels?.map((l) => ({ ...l, position: '' }))),
    [labels, extras],
  );
}
