import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { notesQuery } from '../lib/notes-api.js';
import { useSelectionStore } from '../stores/selection.js';
import { useSettled } from './use-settled.js';

/** The selected notes in the order they were picked, which is the one Keep moves them in. */
export function useSelectedNotes(): FullNote[] {
  const selected = useSelectionStore((s) => s.selected);
  const { data: notes } = useQuery(notesQuery);
  return useMemo(() => {
    if (selected.size === 0 || !notes) return [];
    const byId = new Map(notes.map((n) => [n.id, n]));
    return [...selected].flatMap((id) => byId.get(id) ?? []);
  }, [selected, notes]);
}

/** Two frames to start and Keep's 218ms to slide, with room to spare. */
const COVERED_AFTER_MS = 300;

/**
 * The selection bar has slid all the way over the header, which then goes: a
 * header left painted under the bar would take the subpixel antialiasing from
 * the bar's words (an overlapped layer).
 */
export function useHeaderCovered(): boolean {
  const selecting = useSelectionStore((s) => s.selected.size > 0);
  return useSettled(selecting, COVERED_AFTER_MS) && selecting;
}
