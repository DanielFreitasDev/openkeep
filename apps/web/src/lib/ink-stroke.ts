import type { DrawingStroke, DrawingTool } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';

/**
 * Keep's ink does not follow the pointer; it follows a weight the pointer pulls
 * on a spring. That is Google's open-source ink-stroke-modeler, and with that
 * library's default numbers a stroke lands where Keep's does. It is what
 * steadies a trembling hand and tightens a quick loop.
 */
const SPRING = 11 / 32_400;
const DRAG = 72;
/** The weight moves at least this often, however rarely the pointer reports. */
const STEP_MS = 1000 / 180;
/** Longer than the spring takes to settle: a pause needs no more steps than this. */
const PAUSE_MS = 1000;
/** The end of the stroke catches up with the pointer in this many steps, or this close. */
const CATCH_UP_STEPS = 20;
const CAUGHT_UP = 0.001;
/** Points closer than this to the last one are not worth storing. */
const MIN_GAP = 0.35;
/** The most points a stroke holds on the way, with room for its end to catch up. */
const POINTS_MAX = LIMITS.drawingPointsPerStrokeMax - CATCH_UP_STEPS - 1;

/**
 * Keep's pen swells with its speed, the same curve at every size: [px/ms, share
 * of the size's width]. Fitted to strokes of known speed on keep.google.com.
 */
const PEN_CURVE = [
  [0, 0.2],
  [0.34, 0.353],
  [0.78, 0.71],
  [1.5, 1.353],
  [2.2, 1.642],
  [3, 1.75],
] as const;
/** A turn counts as slowing down, and more so the tighter it is: seconds, against rad/s. */
const PEN_TURN = 0.038;
/** The line opens and closes no faster than this, per px drawn: hence the tapers. */
const PEN_SLOPE = 0.039;
/** A tap leaves a dot of this share. */
const PEN_DOT = 0.375;
/** Keep draws no line thinner than a pixel. */
const PEN_MIN = 1;

function penShare(speed: number): number {
  let [fromSpeed, fromShare]: readonly [number, number] = PEN_CURVE[0];
  for (const [toSpeed, toShare] of PEN_CURVE) {
    if (speed < toSpeed) {
      const t = (speed - fromSpeed) / (toSpeed - fromSpeed);
      return fromShare + (toShare - fromShare) * t;
    }
    [fromSpeed, fromShare] = [toSpeed, toShare];
  }
  return fromShare;
}

/** The weight: where it is (page px), how fast it goes (px/s), how wide the pen is there. */
interface Tip {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
}

const hundredths = (n: number) => Math.round(n * 100) / 100;

export interface InkStroke {
  /** The pointer moved, in page px; `at` is the event's time in ms. */
  move(x: number, y: number, at: number): void;
  /** The stroke to show now, its end drawn out to where the pointer already is. */
  shown(): DrawingStroke;
  /** The pointer lifted: the finished stroke. */
  end(x: number, y: number, at: number): DrawingStroke;
}

/**
 * One stroke, from the press to the lift. `size` is the width Keep gives the
 * chosen dot; `scale` is the zoom, because the pen reads the hand's own speed.
 */
export function startInk(
  look: { tool: DrawingTool; color: string; size: number },
  x: number,
  y: number,
  at: number,
  scale = 1,
): InkStroke {
  const { size } = look;
  const swells = look.tool === 'pen';
  const stroke: DrawingStroke = { ...look, points: [hundredths(x), hundredths(y)] };
  let tip: Tip = { x, y, vx: 0, vy: 0, width: size * penShare(0) };
  let pointer = { x, y, at };
  if (swells) stroke.widths = [widthOf(tip)];

  function widthOf(t: Tip) {
    return hundredths(Math.max(PEN_MIN, t.width));
  }

  /** One step of the weight towards the pointer. */
  function pull(from: Tip, toX: number, toY: number, ms: number): Tip {
    const seconds = ms / 1000;
    const ax = (toX - from.x) / SPRING - DRAG * from.vx;
    const ay = (toY - from.y) / SPRING - DRAG * from.vy;
    const vx = from.vx + ax * seconds;
    const vy = from.vy + ay * seconds;
    const next: Tip = { x: from.x + vx * seconds, y: from.y + vy * seconds, vx, vy, width: 0 };
    const speed = Math.hypot(vx, vy);
    const turning = speed > 0 ? Math.abs(ax * vy - ay * vx) / speed ** 2 : 0;
    const pace = (speed * scale * Math.exp(-((PEN_TURN * turning) ** 2) / 2)) / 1000;
    const limit = PEN_SLOPE * Math.hypot(next.x - from.x, next.y - from.y);
    const change = size * penShare(pace) - from.width;
    next.width = from.width + Math.max(-limit, Math.min(limit, change));
    return next;
  }

  /** The steps that bring the end to the pointer, halved whenever one would overshoot. */
  function catchUp(from: Tip): Tip[] {
    const steps: Tip[] = [];
    let last = from;
    let ms = STEP_MS;
    for (let i = 0; i < CATCH_UP_STEPS; i++) {
      const next = pull(last, pointer.x, pointer.y, ms);
      const [dx, dy] = [next.x - last.x, next.y - last.y];
      if (Math.hypot(dx, dy) < CAUGHT_UP) break;
      const along = (pointer.x - last.x) * dx + (pointer.y - last.y) * dy;
      if (along < dx * dx + dy * dy) {
        ms /= 2;
        continue;
      }
      steps.push(next);
      last = next;
      if (Math.hypot(pointer.x - last.x, pointer.y - last.y) < CAUGHT_UP) break;
    }
    return steps;
  }

  function add(s: DrawingStroke, t: Tip, gap: number) {
    const [px, py] = [hundredths(t.x), hundredths(t.y)];
    const [lastX = 0, lastY = 0] = s.points.slice(-2);
    if (Math.hypot(px - lastX, py - lastY) < gap) return;
    s.points.push(px, py);
    s.widths?.push(widthOf(t));
  }

  /** A hand that never lifts must not run out of ink: the stroke goes on with every other point. */
  function thin(s: DrawingStroke) {
    s.points = s.points.filter((_, i) => i % 4 < 2);
    if (s.widths) s.widths = s.widths.filter((_, i) => i % 2 === 0);
  }

  function move(toX: number, toY: number, when: number) {
    const elapsed = Math.min(PAUSE_MS, Math.max(0, when - pointer.at));
    const steps = Math.max(1, Math.ceil(elapsed / STEP_MS));
    for (let i = 1; i <= steps; i++) {
      const [px, py] = [
        pointer.x + ((toX - pointer.x) * i) / steps,
        pointer.y + ((toY - pointer.y) * i) / steps,
      ];
      tip = pull(tip, px, py, elapsed / steps);
      add(stroke, tip, MIN_GAP);
      if (stroke.points.length >= POINTS_MAX * 2) thin(stroke);
    }
    pointer = { x: toX, y: toY, at: when };
  }

  function shown(): DrawingStroke {
    const s: DrawingStroke = { ...stroke, points: [...stroke.points] };
    if (stroke.widths) s.widths = [...stroke.widths];
    const ahead = catchUp(tip);
    for (const t of ahead) add(s, t, MIN_GAP);
    const last = ahead.at(-1) ?? tip;
    add(s, last, 0.01);
    return s;
  }

  return {
    move,
    shown,
    end(toX, toY, when) {
      move(toX, toY, when);
      const s = shown();
      if (s.widths) {
        const [firstX = 0, firstY = 0] = s.points;
        const still = s.points.every((n, i) => Math.abs(n - (i % 2 ? firstY : firstX)) < 1);
        if (still) s.widths.fill(hundredths(Math.max(PEN_MIN, size * PEN_DOT)));
        // The average, for whoever draws the stroke without reading its widths.
        s.size = hundredths(s.widths.reduce((sum, width) => sum + width, 0) / s.widths.length);
      }
      return s;
    },
  };
}
