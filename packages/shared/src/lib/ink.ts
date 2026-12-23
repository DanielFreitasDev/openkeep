/**
 * The geometry of flat-tipped ink: Keep's highlighter.
 *
 * That ink is translucent and darkens where a stroke runs over itself, but not
 * at its joints nor on the inside of a bend. One path filled whole would never
 * darken, and overlapping caps would darken at every step. So a stroke is cut
 * into stretches that turn too little to meet themselves, and each stretch is
 * painted once: the ink is even inside it, and doubles where two stretches cross.
 *
 * Shared because a drawing is rendered twice from the same vectors: by the
 * browser, and by the MCP rasterizer.
 */

/** A convex polygon, flat `[x0, y0, x1, y1, …]`, always wound the same way. */
export type InkPolygon = number[];

/** Points closer than this have no direction of their own, only a hand's jitter. */
const STEP = 2;
/** A stretch that has turned this much could soon meet itself: start another. */
const STRETCH_TURN = Math.PI / 2;
/**
 * Not inside a bend, though. Keep lays the inside of a bend once, until the inner
 * edge is this many half-widths away from where it turned back.
 */
const BEND_REACH = 2.5;
/** A curl tighter than the tip never gets that far: having turned this much ends its stretch. */
const CURL_TURN = (5 * Math.PI) / 4;
/** Gentler bends share a mitred edge; sharper ones get a rounded corner. */
const MITRE_TURN = Math.PI / 5;
/** Arc step of a rounded corner. */
const CORNER_STEP = Math.PI / 12;

interface Vec {
  x: number;
  y: number;
}
interface Edge {
  left: Vec;
  right: Vec;
}
const SIDES = ['left', 'right'] as const;

/** Points at least a step apart, both ends kept. */
function spaced(points: readonly number[]): Vec[] {
  const out: Vec[] = [];
  let last: Vec | undefined;
  let end: Vec | undefined;
  for (let i = 0; i + 1 < points.length; i += 2) {
    end = { x: points[i] ?? 0, y: points[i + 1] ?? 0 };
    if (last && Math.hypot(end.x - last.x, end.y - last.y) < STEP) continue;
    out.push(end);
    last = end;
  }
  if (last && end && last !== end && Math.hypot(end.x - last.x, end.y - last.y) > 0.01) {
    if (out.length > 1) out.pop();
    out.push(end);
  }
  return out;
}

function direction(a: Vec, b: Vec): Vec {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
}

/** The stroke's edge across `at`, for a tip moving along `dir`. */
function across(at: Vec, dir: Vec, reach: number): Edge {
  return {
    left: { x: at.x - dir.y * reach, y: at.y + dir.x * reach },
    right: { x: at.x + dir.y * reach, y: at.y - dir.x * reach },
  };
}

function wound(polygon: InkPolygon): InkPolygon {
  let area = 0;
  const n = polygon.length;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n;
    area += (polygon[i] ?? 0) * (polygon[j + 1] ?? 0) - (polygon[j] ?? 0) * (polygon[i + 1] ?? 0);
  }
  if (area >= 0) return polygon;
  const reversed: number[] = [];
  for (let i = n - 2; i >= 0; i -= 2) reversed.push(polygon[i] ?? 0, polygon[i + 1] ?? 0);
  return reversed;
}

/** The slab between two edges, as triangles: inside a tight bend it folds over. */
function slab(from: Edge, to: Edge): InkPolygon[] {
  return [
    wound([from.left.x, from.left.y, to.left.x, to.left.y, to.right.x, to.right.y]),
    wound([from.left.x, from.left.y, to.right.x, to.right.y, from.right.x, from.right.y]),
  ];
}

/** The outside of a sharp turn, rounded (a full half disc when it doubles back). */
function corner(at: Vec, dir: Vec, turn: number, reach: number): InkPolygon {
  const side = turn < 0 ? 1 : -1;
  const start = Math.atan2(dir.x * side, -dir.y * side);
  const steps = Math.max(1, Math.ceil(Math.abs(turn) / CORNER_STEP));
  const polygon = [at.x, at.y];
  for (let i = 0; i <= steps; i++) {
    const angle = start + (turn * i) / steps;
    polygon.push(at.x + Math.cos(angle) * reach, at.y + Math.sin(angle) * reach);
  }
  return wound(polygon);
}

/** The share of `move` after which a point is `far` from `centre`: past 1, it is not yet. */
function leaves(centre: Vec, far: number, from: Vec, move: Vec): number {
  const [x, y] = [from.x - centre.x, from.y - centre.y];
  const length2 = move.x ** 2 + move.y ** 2;
  const rest = (x ** 2 + y ** 2 - far ** 2) / length2;
  const half = (x * move.x + y * move.y) / length2;
  return rest > 0 ? 0 : Math.sqrt(half ** 2 - rest) - half;
}

/**
 * A stroke of a square, flat tip `width` across, as stretches of polygons. Fill
 * the polygons of a stretch together (non-zero), and each stretch on its own.
 */
export function flatStroke(points: readonly number[], width: number): InkPolygon[][] {
  const reach = width / 2;
  const path = spaced(points);
  const first = path[0];
  const second = path[1];
  if (!first) return [];
  if (!second) {
    const { x, y } = first;
    return [
      [[x - reach, y - reach, x + reach, y - reach, x + reach, y + reach, x - reach, y + reach]],
    ];
  }

  const stretches: InkPolygon[][] = [];
  let stretch: InkPolygon[] = [];
  // Where the stretch is heading, against where it began, and how far it has swung either way.
  let [heading, least, most] = [0, 0, 0];
  let dir = direction(first, second);
  // The tip is square: it reaches half its width past both ends.
  let from = across({ x: first.x - dir.x * reach, y: first.y - dir.y * reach }, dir, reach);
  // How far each edge has come, and whether it is held there because a bend sent it back.
  let front = from;
  let held = { left: false, right: false };
  const startAnother = () => {
    stretches.push(stretch);
    stretch = [];
    [heading, least, most] = [0, 0, 0];
    front = from;
    held = { left: false, right: false };
  };
  const advance = (edge: Edge, along: Vec) => {
    const next = { ...front };
    for (const side of SIDES) {
      const [x, y] = [edge[side].x - front[side].x, edge[side].y - front[side].y];
      if (x * along.x + y * along.y < 1e-6) held[side] = true;
      if (Math.hypot(x, y) > BEND_REACH * reach) held[side] = false;
      if (!held[side]) next[side] = edge[side];
    }
    front = next;
  };
  for (let i = 1; i < path.length; i++) {
    const before = path[i - 1] ?? first;
    const at = path[i] ?? second;
    const ahead = path[i + 1];
    if (most - least > CURL_TURN) startAnother();
    else if (most - least > STRETCH_TURN) {
      const move = { x: at.x - before.x, y: at.y - before.y };
      const edge = across(before, dir, reach);
      const clear = SIDES.filter((side) => held[side]).map((side) =>
        leaves(front[side], BEND_REACH * reach, edge[side], move),
      );
      const share = Math.max(0, ...clear);
      if (share <= 1) {
        if (share > 0) {
          const place = { x: before.x + move.x * share, y: before.y + move.y * share };
          const cut = across(place, dir, reach);
          stretch.push(...slab(from, cut));
          from = cut;
        }
        startAnother();
      }
    }
    if (!ahead) {
      const end = { x: at.x + dir.x * reach, y: at.y + dir.y * reach };
      stretch.push(...slab(from, across(end, dir, reach)));
      break;
    }
    const next = direction(at, ahead);
    const turn = Math.atan2(dir.x * next.y - dir.y * next.x, dir.x * next.x + dir.y * next.y);
    if (Math.abs(turn) < MITRE_TURN) {
      const half = Math.cos(turn / 2);
      const middle = { x: (dir.x + next.x) / (2 * half), y: (dir.y + next.y) / (2 * half) };
      const joint = across(at, middle, reach / half);
      stretch.push(...slab(from, joint));
      from = joint;
    } else {
      const edge = across(at, dir, reach);
      stretch.push(...slab(from, edge), corner(at, dir, turn, reach));
      advance(edge, dir);
      from = across(at, next, reach);
    }
    advance(from, next);
    dir = next;
    heading += turn;
    least = Math.min(least, heading);
    most = Math.max(most, heading);
  }
  stretches.push(stretch);
  return stretches;
}
