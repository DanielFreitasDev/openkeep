import { registerNotesOverlay } from './notes-overlay.js';

/**
 * Attachments taken off a note while their "Undo" is still on offer. The server
 * is only told once that offer is gone, so until then whatever it sends is
 * shown without them, and none of them is uploaded.
 */
const holds = new Set<{ ids: string[] }>();

export interface Hold {
  /** False once the page sent the deletion itself on its way out. */
  waiting: () => boolean;
  release: () => void;
}

export function holdRemoval(ids: string[]): Hold {
  const hold = { ids };
  holds.add(hold);
  return { waiting: () => holds.has(hold), release: () => void holds.delete(hold) };
}

export const isBeingRemoved = (id: string) => [...holds].some((h) => h.ids.includes(id));

/** Every one still waiting, and no longer: the page is going away. */
export function takeHeldRemovals(): string[] {
  const ids = [...holds].flatMap((h) => h.ids);
  holds.clear();
  return ids;
}

registerNotesOverlay((list) =>
  holds.size === 0
    ? list
    : list.map((n) =>
        n.attachments.some((a) => isBeingRemoved(a.id))
          ? { ...n, attachments: n.attachments.filter((a) => !isBeingRemoved(a.id)) }
          : n,
      ),
);
