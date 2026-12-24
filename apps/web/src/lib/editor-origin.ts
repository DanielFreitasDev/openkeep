/**
 * One-shot handoff from a clicked card to the note it opens: the card's rect,
 * which the note grows out of (Keep web), and whether it opens on the people it
 * is shared with, as from the card's Collaborator button. Deep links hand over
 * nothing: no morph, and the note itself.
 */
let origin: { noteId: string; rect: DOMRect | null; people: boolean } | null = null;

export function setEditorOrigin(noteId: string, rect: DOMRect | null, people = false): void {
  origin = { noteId, rect, people };
}

/** Read as the note first renders; `takeEditorOrigin` uses it up once it is on screen. */
export function opensOnPeople(noteId: string): boolean {
  return origin?.noteId === noteId && origin.people;
}

export function takeEditorOrigin(noteId: string): DOMRect | null {
  if (origin?.noteId !== noteId) return null;
  const { rect } = origin;
  origin = null;
  return rect;
}
