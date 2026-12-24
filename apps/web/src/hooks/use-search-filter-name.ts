import type { FullNote } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { notesQuery } from '../lib/notes-api.js';

/** The tiles picked on the search screen, as its address holds them. */
export interface PickedTiles {
  type?: string | undefined;
  thing?: string | undefined;
  label?: string | undefined;
  color?: string | undefined;
  collaborator?: string | undefined;
}

/**
 * What the picked tiles are called, for the search box to say what it searches
 * in: Keep's shows no other sign of the filter, and calls a person by their
 * address there (its script and account, 2026-12-22; MATRIX SRCH-10). Null
 * when none is picked.
 */
export function useSearchFilterName(tiles: PickedTiles): string | null {
  const { t } = useTranslation('search');
  const { collaborator } = tiles;
  const nameOf = useCallback(
    (notes: FullNote[]) => {
      if (!collaborator) return null;
      for (const note of notes) {
        const person = note.collaborators.find((c) => c.userId === collaborator);
        if (person) return person.email;
      }
      return null;
    },
    [collaborator],
  );
  const { data: person } = useQuery({ ...notesQuery, select: nameOf });

  const names = [
    tiles.type && t(`type_${tiles.type}`),
    tiles.label,
    tiles.thing && t(`thing_${tiles.thing}`),
    // Someone can leave the last shared note while their tile is still picked.
    collaborator && (person ?? collaborator),
    tiles.color && t(`notes:color_${tiles.color}`),
  ].filter(Boolean);
  return names.length > 0 ? names.join(' ') : null;
}
