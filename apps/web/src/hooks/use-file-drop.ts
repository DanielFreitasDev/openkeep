import { type RefObject, useEffect, useEffectEvent, useId, useSyncExternalStore } from 'react';
import { clientId } from '../lib/client-id.js';

/**
 * Files dragged in from outside the page (MATRIX PIC-02), as Keep takes them:
 * every card that can be edited, the composer and the open note are targets,
 * and the one under the pointer covers itself with "Drop images here". Over
 * anything else the cover shows on the main target, as a hint of where the
 * files can go, and letting go of them there does nothing.
 */
interface Target {
  element: RefObject<HTMLElement | null>;
  /** An open note takes the board's place: only the front layer's targets count. */
  layer: 'board' | 'note';
  main: boolean;
  enabled: boolean;
  drop: (files: File[]) => void;
}

const targets = new Map<string, Target>();
const watchers = new Set<() => void>();
let covered: string | null = null;

function cover(id: string | null) {
  if (id === covered) return;
  covered = id;
  for (const watcher of watchers) watcher();
}

function watch(watcher: () => void) {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/** Makes `element` take the files dropped on it; answers whether it shows its cover now. */
export function useFileDrop({
  element,
  layer,
  main = false,
  enabled,
  onFiles,
}: Omit<Target, 'main' | 'drop'> & { main?: boolean; onFiles: Target['drop'] }): boolean {
  const id = useId();
  const drop = useEffectEvent(onFiles);
  useEffect(() => {
    targets.set(id, { element, layer, main, enabled, drop });
    return () => {
      targets.delete(id);
      if (covered === id) cover(null);
    };
  }, [id, element, layer, main, enabled]);
  return useSyncExternalStore(watch, () => covered === id);
}

/** Put on what the page itself drags out: a picture of the note is not a file to add to it. */
const OWN_DRAG = `application/x-openkeep-${clientId.toLowerCase()}`;
/** A browser that never says the drag left still stops saying where it is. */
const GONE_AFTER_MS = 1500;

/** The page's side of it: hears every drag and finds its target. One per page. */
export function useFileDrops() {
  useEffect(() => {
    /** The element the pointer entered last; leaving any other one means nothing. */
    let entered: EventTarget | null = null;
    let gone: ReturnType<typeof setTimeout> | undefined;

    const isFileDrag = (e: DragEvent) => {
      const types = e.dataTransfer?.types;
      if (!types?.includes('Files') || types.includes(OWN_DRAG)) return false;
      // The browser's own file field takes files by itself.
      return !(e.target instanceof Element && e.target.closest('input[type="file"]'));
    };
    const front = () => {
      const all = [...targets];
      const layer = all.some(([, target]) => target.layer === 'note') ? 'note' : 'board';
      return all.filter(([, target]) => target.enabled && target.layer === layer);
    };
    const under = (e: DragEvent) =>
      front().find(([, { element }]) => element.current?.contains(e.target as Node));
    const leave = () => {
      clearTimeout(gone);
      entered = null;
      cover(null);
    };

    const onStart = (e: DragEvent) => e.dataTransfer?.setData(OWN_DRAG, '1');
    const onOver = (e: DragEvent) => {
      if (!isFileDrag(e) || !e.dataTransfer) return;
      // Always taken: the browser would leave the app to show a file it is given.
      e.preventDefault();
      e.stopPropagation();
      entered = e.type === 'dragenter' ? e.target : entered;
      const target = under(e);
      e.dataTransfer.dropEffect = target ? 'copy' : 'none';
      cover((target ?? front().find(([, { main }]) => main))?.[0] ?? null);
      clearTimeout(gone);
      gone = setTimeout(leave, GONE_AFTER_MS);
    };
    const onLeave = (e: DragEvent) => {
      if (e.target === entered) leave();
    };
    const onDrop = (e: DragEvent) => {
      if (!isFileDrag(e) || !e.dataTransfer) return;
      e.preventDefault();
      e.stopPropagation();
      const target = under(e);
      const files = Array.from(e.dataTransfer.files);
      leave();
      target?.[1].drop(files);
    };

    const capture = { capture: true } as const;
    document.addEventListener('dragstart', onStart, capture);
    document.addEventListener('dragenter', onOver, capture);
    document.addEventListener('dragover', onOver, capture);
    document.addEventListener('dragleave', onLeave, capture);
    document.addEventListener('drop', onDrop, capture);
    return () => {
      leave();
      document.removeEventListener('dragstart', onStart, capture);
      document.removeEventListener('dragenter', onOver, capture);
      document.removeEventListener('dragover', onOver, capture);
      document.removeEventListener('dragleave', onLeave, capture);
      document.removeEventListener('drop', onDrop, capture);
    };
  }, []);
}
