import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { slotUnder } from '../lib/reorder.js';

/** How far the pointer goes before the drag takes a direction (Keep). */
const LOCK_PX = 5;
/** Where a row stops being an item of its own, from the list's left edge (Keep). */
const INDENT_AT_PX = 25;
/** The list scrolls by itself near the edges of its scroller (Keep's step). */
const EDGE_PX = 32;
const SCROLL_STEP_PX = 8;
const SCROLL_EVERY_MS = 50;

/**
 * A drag of one row, as Keep runs it: the first 5px say which kind it is.
 * Up or down lifts the row, which follows the pointer that way only, over a
 * gap the others open for it; sideways moves its indentation and nothing else.
 */
export type RowDrag =
  | { key: string; mode: 'order'; slot: number; height: number }
  | { key: string; mode: 'indent'; indent: 0 | 1 };

interface RowDragArgs {
  rowRefs: React.RefObject<Map<string, HTMLElement>>;
  /** The rows on screen that stay put while `key` is dragged. */
  othersOf: (key: string) => readonly { key: string }[];
  /** Whether a row has another above it to go under. */
  canIndent: (key: string) => boolean;
  onDrop: (drag: RowDrag) => void;
}

interface Gesture {
  key: string;
  pointerId: number;
  start: { x: number; y: number };
  last: { x: number; y: number };
  /** From the row's top edge to the middle of its handle, which the pointer holds. */
  grip: number;
  drag: RowDrag | null;
  /** Undoes what the drag set up outside React. */
  stop: () => void;
}

const sameDrag = (a: RowDrag | null, b: RowDrag | null) => JSON.stringify(a) === JSON.stringify(b);

/** The nearest box around `el` that scrolls up and down. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/**
 * The drag of a list's rows: `boxProps` go on the box that holds the rows and
 * nothing else, `handleProps(key)` on a row's handle. The box captures the
 * pointer, so the gesture goes on outside the list, works the same with a
 * finger, and outlives the rows' moves in the page. The lifted row's place is
 * written straight to its style: only a change of slot is worth a render.
 */
export function useRowDrag(args: RowDragArgs) {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const argsRef = useRef(args);
  argsRef.current = args;
  const gesture = useRef<Gesture | null>(null);

  const end = useCallback((drop: boolean) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    g.stop();
    const row = argsRef.current.rowRefs.current.get(g.key);
    row?.removeAttribute('data-lifted');
    row?.style.removeProperty('top');
    if (g.drag) flushSync(() => setDrag(null));
    if (drop && g.drag) argsRef.current.onDrop(g.drag);
  }, []);
  useEffect(() => () => gesture.current?.stop(), []);

  const follow = useCallback(() => {
    const g = gesture.current;
    const box = boxRef.current;
    const { rowRefs, othersOf, canIndent } = argsRef.current;
    const row = g && rowRefs.current.get(g.key);
    if (!g || !box || !row) return;

    const dx = Math.abs(g.last.x - g.start.x);
    const dy = Math.abs(g.last.y - g.start.y);
    const mode = g.drag?.mode ?? (Math.max(dx, dy) < LOCK_PX ? null : dx > dy ? 'indent' : 'order');
    if (mode === null) return;

    const edges = box.getBoundingClientRect();
    let next: RowDrag;
    if (mode === 'indent') {
      if (!canIndent(g.key)) return;
      next = { key: g.key, mode, indent: g.last.x - edges.left >= INDENT_AT_PX ? 1 : 0 };
    } else {
      const height = g.drag?.mode === 'order' ? g.drag.height : row.offsetHeight;
      const top = g.last.y - g.grip - edges.top;
      const heights = othersOf(g.key).map((r) => rowRefs.current.get(r.key)?.offsetHeight ?? 0);
      next = { key: g.key, mode, slot: slotUnder(top, heights), height };
      row.style.top = `${top}px`;
      row.setAttribute('data-lifted', '');
    }
    if (sameDrag(g.drag, next)) return;
    g.drag = next;
    flushSync(() => setDrag(next));
  }, []);

  const begin = useCallback(
    (key: string, e: PointerEvent<HTMLElement>) => {
      const box = boxRef.current;
      const row = argsRef.current.rowRefs.current.get(key);
      if (e.button !== 0 || !box || !row || gesture.current) return;
      const grip = e.currentTarget.getBoundingClientRect();
      const at = { x: e.clientX, y: e.clientY };
      const scroller = scrollerOf(box);
      const timer = window.setInterval(() => {
        const g = gesture.current;
        if (g?.drag?.mode !== 'order' || !scroller) return;
        const edges = scroller.getBoundingClientRect();
        if (g.last.y < edges.top + EDGE_PX) scroller.scrollTop -= SCROLL_STEP_PX;
        else if (g.last.y > edges.bottom - EDGE_PX) scroller.scrollTop += SCROLL_STEP_PX;
      }, SCROLL_EVERY_MS);
      // Escape gives the drag up, not the note.
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !gesture.current?.drag) return;
        event.preventDefault();
        event.stopPropagation();
        end(false);
      };
      scroller?.addEventListener('scroll', follow);
      window.addEventListener('keydown', onKey, true);
      gesture.current = {
        key,
        pointerId: e.pointerId,
        start: at,
        last: at,
        grip: grip.top + grip.height / 2 - row.getBoundingClientRect().top,
        drag: null,
        stop: () => {
          window.clearInterval(timer);
          scroller?.removeEventListener('scroll', follow);
          window.removeEventListener('keydown', onKey, true);
        },
      };
      box.setPointerCapture?.(e.pointerId);
    },
    [end, follow],
  );

  const over = (drop: boolean) => (e: PointerEvent<HTMLElement>) => {
    if (gesture.current?.pointerId === e.pointerId) end(drop);
  };

  return {
    drag,
    boxProps: {
      ref: boxRef,
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (g?.pointerId !== e.pointerId) return;
        g.last = { x: e.clientX, y: e.clientY };
        follow();
      },
      onPointerUp: over(true),
      onPointerCancel: over(false),
      onLostPointerCapture: over(false),
    },
    handleProps: (key: string) => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => begin(key, e),
      // The caret stays where it is, and nothing gets selected on the way.
      onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
    }),
  };
}
