import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useCreateAndOpenNote } from './use-create-note.js';

/**
 * Entry point for the installed app's shortcuts (long-press the icon →
 * "New note" / "New list" / "New drawing"): `?compose=text|list` and
 * `?drawing=new` create the note and open it, exactly as the FAB does. The
 * param is dropped by that same navigation, so a reload of the resulting URL
 * never creates a second note.
 */
export function useComposeShortcut(): void {
  const compose = useSearch({ from: '/_shell', select: (s) => s.compose });
  const draw = useSearch({ from: '/_shell', select: (s) => s.drawing === 'new' && !s.note });
  const createNote = useCreateAndOpenNote();
  const handled = useRef(false);

  useEffect(() => {
    if ((!compose && !draw) || handled.current) return;
    handled.current = true;
    createNote(compose ?? 'text', { draw });
  }, [compose, draw, createNote]);
}
