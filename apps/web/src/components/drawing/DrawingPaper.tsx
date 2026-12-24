import type { DrawingStroke, DrawingTool } from '@openkeep/shared';
import {
  type PointerEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  DRAWING_CANVAS_BG,
  drawGrid,
  drawLassoPath,
  drawPageEdge,
  drawSelectionBox,
  drawStroke,
  drawStrokes,
  inkBounds,
  strokeHitsPoint,
  strokesInPolygon,
  translateStroke,
} from '../../lib/drawing.js';
import { takeBack } from '../../lib/drawing-history.js';
import {
  type DrawingPage,
  lengthen,
  record,
  setWindow,
  walkPage,
} from '../../lib/drawing-pages.js';
import {
  clampView,
  type DrawingView,
  fitView,
  panView,
  reframeView,
  widthView,
  ZOOM_STEP,
  zoomAt,
} from '../../lib/drawing-view.js';
import { type InkStroke, startInk } from '../../lib/ink-stroke.js';

/** How far around the pointer the eraser reaches, in page pixels. */
const ERASER_RADIUS = 10;

/**
 * With the extras the paper also rolls under a stroke, as from a roll: a pen
 * held within `ROLL_EDGE` px of the window's foot moves the page up by
 * `ROLL_SPEED` px a frame, and ink nearer than `ROLL_MARGIN` page px to the end
 * of the paper gets `ROLL_CHUNK` more of it.
 */
const ROLL_EDGE = 44;
const ROLL_SPEED = 9;
const ROLL_MARGIN = 24;
const ROLL_CHUNK = 220;

/** What the paper does for the toolbar and the keyboard. */
export interface PaperHandle {
  walk: (way: 'undo' | 'redo') => void;
  clear: () => void;
  deleteSelection: () => void;
  clearSelection: () => void;
  zoomBy: (factor: number) => void;
  /** The whole page in the window. */
  fit: () => void;
  /** The window is about to change size around the page, which stays at its scale. */
  keepScale: () => void;
  /** The page changed by other hands: its ruling. */
  repaint: () => void;
  /** Whether the key is one of the paper's, and was used. */
  takesKey: (e: KeyboardEvent, onControl: boolean) => boolean;
}

/**
 * One page of the drawing editor: its canvases, what the pointer does on them,
 * and how much of the page the window shows. The page itself changes in place
 * (`lib/drawing-pages.ts`): a pointer's every move must not go through React.
 */
export function DrawingPaper({
  ref,
  page,
  ink,
  tool,
  extras,
  touchPans,
  locked,
  onChange,
  onSelection,
  onZoom,
  onPress,
  onStylus,
}: {
  ref: Ref<PaperHandle>;
  page: DrawingPage;
  tool: DrawingTool | 'eraser' | 'lasso';
  /** What the ink tool in hand draws with. */
  ink: { color: string; size: number };
  /** The paper rolls under a stroke, zooms out to the whole page and takes more keys. */
  extras: boolean;
  /** Fingers move the paper; the ink is the stylus's. */
  touchPans: boolean;
  locked: boolean;
  /** Something was done to the page. */
  onChange: (paper: { grew: boolean; stopped: boolean }) => void;
  onSelection: (some: boolean) => void;
  onZoom: (scale: number) => void;
  /** A pointer went down on the paper, or the last one left it. */
  onPress: (down: boolean) => void;
  onStylus: () => void;
}) {
  const { t } = useTranslation('drawing');
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inkedRef = useRef<HTMLCanvasElement | null>(null);
  const liveRef = useRef<HTMLCanvasElement | null>(null);

  // Whatever gesture is under way: a stroke, the eraser's catch, the lasso's
  // loop, what it caught and the drag that moves it.
  const strokeRef = useRef<InkStroke | null>(null);
  const eraseRef = useRef<{ index: number; stroke: DrawingStroke }[] | null>(null);
  const lassoRef = useRef<number[] | null>(null);
  const selRef = useRef<DrawingStroke[]>([]);
  const moveRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const rollRef = useRef(0);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  // The view follows the window until the person takes it over; from then on a
  // resize only keeps what they chose within the page.
  const viewRef = useRef<DrawingView>({ scale: 1, offX: 0, offY: 0 });
  const windowRef = useRef({ w: 0, h: 0 });
  const fitRef = useRef<'width' | 'page' | null>(page.photoId ? 'page' : 'width');
  const keepScaleRef = useRef(false);
  const frameRef = useRef(0);
  const inkedFrameRef = useRef(0);

  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const stylusRef = useRef<number | null>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const pinchRef = useRef<{ dist: number; scale: number; px: number; py: number } | null>(null);
  const spaceRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const holdSpace = (held: boolean) => {
    spaceRef.current = held;
    setSpaceHeld(held);
  };

  /** A canvas wiped clean, ready to be drawn on in page pixels. */
  const freshContext = (canvas: HTMLCanvasElement | null) => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return onPage(ctx);
  };

  const onPage = (ctx: CanvasRenderingContext2D) => {
    const dpr = window.devicePixelRatio || 1;
    const { scale, offX, offY } = viewRef.current;
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    return ctx;
  };

  /** Draws with the page's edge as the limit. */
  const withinPage = (ctx: CanvasRenderingContext2D, draw: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, page.width, page.height);
    ctx.clip();
    draw();
    ctx.restore();
  };

  const redrawInked = () => {
    const ctx = freshContext(inkedRef.current);
    if (!ctx) return;
    const { width, height, photo } = page;
    ctx.fillStyle = DRAWING_CANVAS_BG;
    ctx.fillRect(0, 0, width, height);
    if (photo) ctx.drawImage(photo, 0, 0, width, height);
    drawGrid(ctx, page.background, width, height);
    if (!photo) drawPageEdge(ctx, width, height);
    withinPage(ctx, () => drawStrokes(ctx, page.strokes));
  };

  const redrawLive = () => {
    const ctx = freshContext(liveRef.current);
    if (!ctx) return;
    const { scale } = viewRef.current;
    const stroke = strokeRef.current;
    const lasso = lassoRef.current;
    const box = selRef.current.length > 0 ? inkBounds(selRef.current) : null;
    withinPage(ctx, () => {
      if (stroke) drawStroke(ctx, stroke.shown());
      if (lasso) drawLassoPath(ctx, lasso, scale);
      if (box) drawSelectionBox(ctx, box, scale);
    });
  };

  const scheduleLive = () => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      redrawLive();
    });
  };

  // Panning repaints every stroke, so it goes through a frame too.
  const scheduleInked = () => {
    if (inkedFrameRef.current) return;
    inkedFrameRef.current = requestAnimationFrame(() => {
      inkedFrameRef.current = 0;
      redrawInked();
    });
  };

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      cancelAnimationFrame(inkedFrameRef.current);
      cancelAnimationFrame(rollRef.current);
    },
    [],
  );

  const commitView = (next: DrawingView) => {
    const { w, h } = windowRef.current;
    fitRef.current = null;
    viewRef.current = clampView(next, page, w, h);
    onZoom(viewRef.current.scale);
    scheduleInked();
    scheduleLive();
  };

  /** Keep stops zooming out when the paper is as wide as the window; a photo shows whole. */
  const zoomFloor = () =>
    page.photoId || extras ? 0 : windowRef.current.w / Math.max(1, page.width);

  /** Zoom about a point of the window (the pointer), or about its middle. */
  const zoomBy = (factor: number, cx?: number, cy?: number) => {
    const { w, h } = windowRef.current;
    const view = viewRef.current;
    const scale = Math.max(zoomFloor(), view.scale * factor);
    commitView(zoomAt(view, page, w, h, scale, cx ?? w / 2, cy ?? h / 2));
  };

  const panBy = (dx: number, dy: number) =>
    commitView(panView(viewRef.current, page, windowRef.current.w, windowRef.current.h, dx, dy));

  const fitPage = () => {
    commitView(fitView(page, windowRef.current.w, windowRef.current.h));
    fitRef.current = 'page';
  };

  const layOut = useEffectEvent(() => {
    const w = boxRef.current?.clientWidth ?? 0;
    const h = boxRef.current?.clientHeight ?? 0;
    if (w === 0 || h === 0) return;
    windowRef.current = { w, h };
    setWindow(page, h);
    const how = keepScaleRef.current ? null : fitRef.current;
    keepScaleRef.current = false;
    if (how === 'width') {
      // Keep opens a page as wide as the window, from its top, with room under the ink.
      const scale = w / page.width;
      const drawn = inkBounds(page.strokes);
      const end = drawn ? drawn.bottom * scale + page.room : 0;
      lengthen(page, Math.max(h, end) / scale);
      viewRef.current = widthView(page, w, h);
    } else if (how === 'page') {
      viewRef.current = fitView(page, w, h);
    } else if (page.photoId) {
      viewRef.current = clampView(viewRef.current, page, w, h);
    } else {
      lengthen(page, h / Math.max(viewRef.current.scale, w / page.width));
      viewRef.current = reframeView(viewRef.current, page, w, h);
    }
    onZoom(viewRef.current.scale);
    const dpr = window.devicePixelRatio || 1;
    for (const canvas of [inkedRef.current, liveRef.current]) {
      if (!canvas) continue;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    redrawInked();
    redrawLive();
  });

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    layOut();
    const observer = new ResizeObserver(() => layOut());
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Ctrl/⌘ and the wheel zoom at the pointer, the wheel alone moves the paper.
  // Attached by hand because React's onWheel is passive: it cannot stop the
  // browser from zooming the whole page out from under the canvas.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault();
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? windowRef.current.h : 1;
    if (e.ctrlKey || e.metaKey) {
      zoomBy(Math.exp((-e.deltaY * unit) / 260), e.clientX - box.left, e.clientY - box.top);
    } else {
      panBy(-e.deltaX * unit, -e.deltaY * unit);
    }
  });
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const listener = (e: WheelEvent) => onWheel(e);
    box.addEventListener('wheel', listener, { passive: false });
    return () => box.removeEventListener('wheel', listener);
  }, []);

  const toPage = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = liveRef.current?.getBoundingClientRect();
    const { scale, offX, offY } = viewRef.current;
    const x = (e.clientX - (box?.left ?? 0) - offX) / scale;
    const y = (e.clientY - (box?.top ?? 0) - offY) / scale;
    return [Math.min(Math.max(x, 0), page.width), Math.min(Math.max(y, 0), page.height)];
  };

  /** Keep's paper goes on under the ink: after each change there is room below the lowest of it. */
  const changed = () => {
    const drawn = inkBounds(page.strokes);
    const paper = drawn
      ? lengthen(page, drawn.bottom + page.room)
      : { grew: false, stopped: false };
    if (paper.grew) scheduleInked();
    onChange(paper);
  };

  /** More paper under a pen that comes near its end, in the middle of a stroke. */
  const extendUnder = (clientY: number) => {
    const box = liveRef.current?.getBoundingClientRect();
    if (!box) return;
    const y = (clientY - box.top - viewRef.current.offY) / viewRef.current.scale;
    if (y > page.height - ROLL_MARGIN && lengthen(page, y + ROLL_CHUNK).grew) scheduleInked();
  };

  /**
   * A pen held at the window's foot goes on drawing: every frame the paper
   * grows, rolls up under it and takes another point, since a pointer that has
   * stopped moving sends no events of its own.
   */
  const roll = () => {
    rollRef.current = 0;
    const stroke = strokeRef.current;
    const at = lastPointRef.current;
    const box = liveRef.current?.getBoundingClientRect();
    if (!stroke || !at || !box || at.y < box.bottom - ROLL_EDGE) return;
    extendUnder(at.y);
    panBy(0, -ROLL_SPEED);
    extendUnder(at.y);
    stroke.move(...toPage({ clientX: at.x, clientY: at.y }), performance.now());
    scheduleLive();
    rollRef.current = requestAnimationFrame(roll);
  };

  const stopRolling = () => {
    cancelAnimationFrame(rollRef.current);
    rollRef.current = 0;
  };

  const eraseAt = (x: number, y: number) => {
    const caught = eraseRef.current;
    if (!caught) return;
    const before = caught.length;
    for (let i = page.strokes.length - 1; i >= 0; i--) {
      const stroke = page.strokes[i];
      if (stroke && strokeHitsPoint(stroke, x, y, ERASER_RADIUS)) {
        caught.push({ index: i, stroke });
        page.strokes.splice(i, 1);
      }
    }
    if (caught.length > before) redrawInked();
  };

  const select = (strokes: DrawingStroke[]) => {
    selRef.current = strokes;
    onSelection(strokes.length > 0);
    redrawLive();
  };

  const underWay = () =>
    Boolean(strokeRef.current || eraseRef.current || lassoRef.current || moveRef.current);

  /**
   * Drops the gesture under way (a second finger landed, say) as if it had not
   * begun: what it had erased or moved by then goes back, since no Undo has it.
   */
  const abandonGesture = () => {
    if (!underWay()) return;
    stopRolling();
    if (eraseRef.current) {
      takeBack(page.strokes, { kind: 'erase', entries: eraseRef.current });
      redrawInked();
    }
    if (moveRef.current) {
      takeBack(page.strokes, { kind: 'move', strokes: selRef.current, ...moveRef.current });
      redrawInked();
    }
    strokeRef.current = null;
    eraseRef.current = null;
    lassoRef.current = null;
    moveRef.current = null;
    redrawLive();
  };

  const clearSelection = () => {
    abandonGesture();
    if (selRef.current.length > 0) select([]);
  };

  /** Where a selection can be grabbed: the box of its ink, with the marquee's padding. */
  const onSelectionBox = (x: number, y: number): boolean => {
    const box = selRef.current.length > 0 ? inkBounds(selRef.current) : null;
    if (!box) return false;
    const pad = 6 / viewRef.current.scale;
    return (
      x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad
    );
  };

  /** Drags the selection, which cannot be pushed off the page. */
  const moveSelection = (x: number, y: number) => {
    const drag = moveRef.current;
    const box = selRef.current.length > 0 ? inkBounds(selRef.current) : null;
    if (!drag || !box) return;
    const dx = Math.min(Math.max(x - drag.x, -box.left), page.width - box.right);
    const dy = Math.min(Math.max(y - drag.y, -box.top), page.height - box.bottom);
    if (dx === 0 && dy === 0) return;
    for (const stroke of selRef.current) translateStroke(stroke, dx, dy);
    moveRef.current = { x, y, dx: drag.dx + dx, dy: drag.dy + dy };
    scheduleInked();
    scheduleLive();
  };

  const deleteSelection = () => {
    abandonGesture();
    const selected = selRef.current;
    if (selected.length === 0) return;
    const entries: { index: number; stroke: DrawingStroke }[] = [];
    for (let i = page.strokes.length - 1; i >= 0; i--) {
      const stroke = page.strokes[i];
      if (stroke && selected.includes(stroke)) {
        entries.push({ index: i, stroke });
        page.strokes.splice(i, 1);
      }
    }
    record(page, { kind: 'erase', entries });
    clearSelection();
    redrawInked();
    changed();
  };

  /** Two fingers zoom and move the paper at once, holding the point of it they grabbed. */
  const startPinch = () => {
    const [a, b] = [...pointersRef.current.values()];
    const box = liveRef.current?.getBoundingClientRect();
    if (!a || !b || !box) return;
    abandonGesture();
    panRef.current = null;
    const { scale, offX, offY } = viewRef.current;
    pinchRef.current = {
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      scale,
      px: ((a.x + b.x) / 2 - box.left - offX) / scale,
      py: ((a.y + b.y) / 2 - box.top - offY) / scale,
    };
  };

  const applyPinch = () => {
    const pinch = pinchRef.current;
    const [a, b] = [...pointersRef.current.values()];
    const box = liveRef.current?.getBoundingClientRect();
    if (!pinch || !a || !b || !box) return;
    const reach = Math.hypot(a.x - b.x, a.y - b.y) / pinch.dist;
    const scale = Math.max(zoomFloor(), pinch.scale * reach);
    const mx = (a.x + b.x) / 2 - box.left;
    const my = (a.y + b.y) / 2 - box.top;
    commitView({ scale, offX: mx - pinch.px * scale, offY: my - pinch.py * scale });
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (locked) return;
    const pointers = pointersRef.current;
    if (e.pointerType === 'pen') {
      onStylus();
      // The hand that holds it rests on the glass: its touches mean nothing.
      abandonGesture();
      panRef.current = null;
      pinchRef.current = null;
      pointers.clear();
      stylusRef.current = e.pointerId;
    } else if (stylusRef.current !== null) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    onPress(true);
    if (pointers.size === 2) startPinch();
    if (pointers.size > 1) return;
    // The middle button and the space bar move the paper, as every canvas app does.
    if (e.button === 1 || spaceRef.current || (touchPans && e.pointerType === 'touch')) {
      e.preventDefault();
      abandonGesture();
      panRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const [x, y] = toPage(e);
    if (tool === 'eraser') {
      eraseRef.current = [];
      eraseAt(x, y);
    } else if (tool === 'lasso') {
      // On a selection it takes hold of it; anywhere else a new loop starts.
      if (onSelectionBox(x, y)) {
        moveRef.current = { x, y, dx: 0, dy: 0 };
        return;
      }
      clearSelection();
      lassoRef.current = [x, y];
      scheduleLive();
    } else {
      strokeRef.current = startInk({ tool, ...ink }, x, y, e.timeStamp, viewRef.current.scale);
      scheduleLive();
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current) {
      applyPinch();
      return;
    }
    const pan = panRef.current;
    if (pan) {
      panBy(e.clientX - pan.x, e.clientY - pan.y);
      panRef.current = { pointerId: pan.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    const events =
      'getCoalescedEvents' in e.nativeEvent ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
    if (eraseRef.current) {
      for (const event of events) eraseAt(...toPage(event));
      return;
    }
    if (moveRef.current) {
      moveSelection(...toPage(e));
      return;
    }
    const lasso = lassoRef.current;
    if (lasso) {
      for (const event of events) {
        const [x, y] = toPage(event);
        const [lastX, lastY] = lasso.slice(-2);
        if (Math.hypot(x - (lastX ?? 0), y - (lastY ?? 0)) >= 2 / viewRef.current.scale) {
          lasso.push(x, y);
        }
      }
      scheduleLive();
      return;
    }
    const stroke = strokeRef.current;
    if (!stroke) return;
    if (extras) {
      lastPointRef.current = { x: e.clientX, y: e.clientY };
      extendUnder(e.clientY);
      if (e.clientY < e.currentTarget.getBoundingClientRect().bottom - ROLL_EDGE) stopRolling();
      else if (!rollRef.current) rollRef.current = requestAnimationFrame(roll);
    }
    for (const event of events) stroke.move(...toPage(event), event.timeStamp);
    scheduleLive();
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.delete(e.pointerId)) return;
    if (stylusRef.current === e.pointerId) stylusRef.current = null;
    if (pointersRef.current.size === 0) onPress(false);
    stopRolling();
    if (pinchRef.current) {
      // The finger left over must not become a stroke: it moves the paper until it lifts too.
      pinchRef.current = null;
      const [rest] = pointersRef.current.entries();
      if (rest) panRef.current = { pointerId: rest[0], ...rest[1] };
      return;
    }
    if (panRef.current) {
      if (panRef.current.pointerId === e.pointerId) panRef.current = null;
      return;
    }
    const erased = eraseRef.current;
    const drag = moveRef.current;
    const lasso = lassoRef.current;
    const drawn = strokeRef.current;
    eraseRef.current = null;
    moveRef.current = null;
    lassoRef.current = null;
    strokeRef.current = null;
    if (erased) {
      if (erased.length === 0) return;
      record(page, { kind: 'erase', entries: erased });
      changed();
    } else if (drag) {
      if (drag.dx === 0 && drag.dy === 0) return;
      record(page, { kind: 'move', strokes: selRef.current, dx: drag.dx, dy: drag.dy });
      changed();
    } else if (lasso) {
      select(strokesInPolygon(page.strokes, lasso));
    } else if (drawn) {
      const stroke = drawn.end(...toPage(e), e.timeStamp);
      page.strokes.push(stroke);
      record(page, { kind: 'add', stroke });
      const ctx = inkedRef.current?.getContext('2d');
      if (ctx) withinPage(onPage(ctx), () => drawStroke(ctx, stroke));
      redrawLive();
      changed();
    }
  };

  // The history rearranges the strokes a selection points at, so it lets go of them.
  const walk = (way: 'undo' | 'redo') => {
    clearSelection();
    if (!walkPage(page, way)) return;
    redrawInked();
    changed();
  };

  const clear = () => {
    clearSelection();
    if (page.strokes.length === 0) return;
    record(page, { kind: 'clear', strokes: [...page.strokes] });
    page.strokes.length = 0;
    redrawInked();
    changed();
  };

  /** Keep's editor has the first two of these; the rest are the extras'. */
  const takesKey = (e: KeyboardEvent, onControl: boolean): boolean => {
    const selected = selRef.current.length > 0;
    if (underWay()) {
      // In the middle of a gesture only Escape means anything: it drops it.
      if (e.key !== 'Escape') return false;
      abandonGesture();
    } else if (e.key === 'Escape' && selected) clearSelection();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) deleteSelection();
    else if (!extras) return false;
    else if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === '+' || key === '=') zoomBy(ZOOM_STEP);
      else if (key === '-') zoomBy(1 / ZOOM_STEP);
      else if (key === '0') fitPage();
      else if (key === 'y' || (key === 'z' && e.shiftKey)) walk('redo');
      else if (key === 'z') walk('undo');
      else return false;
    } else if (e.key === ' ' && !onControl) {
      if (!e.repeat) holdSpace(true);
    } else return false;
    return true;
  };

  const releaseSpace = useEffectEvent(() => holdSpace(false));
  useEffect(() => {
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') releaseSpace();
    };
    // Going to another window swallows the keyup, and a stuck space would eat every stroke.
    const onBlur = () => releaseSpace();
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    walk,
    clear,
    deleteSelection,
    clearSelection,
    zoomBy,
    fit: fitPage,
    keepScale: () => {
      keepScaleRef.current = true;
    },
    repaint: redrawInked,
    takesKey,
  }));

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      <canvas ref={inkedRef} className="absolute inset-0" aria-hidden />
      <canvas
        ref={liveRef}
        className={`absolute inset-0 touch-none ${spaceHeld ? 'cursor-grab' : 'cursor-crosshair'}`}
        aria-label={t('drawing')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
}
