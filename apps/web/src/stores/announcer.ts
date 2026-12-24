import { create } from 'zustand';

interface AnnouncerState {
  /** The last announcement; `id` changes even when the same text is said twice. */
  current: { id: number; text: string } | null;
  announce: (text: string) => void;
}

let nextId = 1;

/**
 * Keep's page-wide live region: it says "Switched to Archive view" or "Text
 * note converted to list note" and keeps the last sentence until the next one.
 * Inside the editor dialog the page is hidden from assistive tech, so the
 * editor announces in its own region instead.
 */
export const useAnnouncerStore = create<AnnouncerState>((set) => ({
  current: null,
  announce: (text) => set({ current: { id: nextId++, text } }),
}));

export const announce = (text: string) => useAnnouncerStore.getState().announce(text);

let forNote: string | null = null;

/** Leaves a sentence for the note that is about to open, whose editor hides this region. */
export function announceInNote(text: string) {
  forNote = text;
}

/** What the editor of a note has to say as it opens. */
export function takeForNote(): string | null {
  const text = forNote;
  forNote = null;
  return text;
}
