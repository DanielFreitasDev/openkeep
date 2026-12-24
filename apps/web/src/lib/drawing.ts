import type { DrawingBackground, DrawingData, DrawingStroke, DrawingTool } from '@openkeep/shared';
import { DRAWING_GRID, flatStroke, type InkPolygon, TOOL_ALPHA } from '@openkeep/shared';

/** Keep's ink palette (sampled from keep.google.com), 4 rows × 7 swatches. */
export const DRAWING_COLORS = [
  '#000000',
  '#FF5252',
  '#FFBC00',
  '#00C853',
  '#00B0FF',
  '#D500F9',
  '#8D6E63',
  '#FAFAFA',
  '#A52714',
  '#EE8100',
  '#558B2F',
  '#01579B',
  '#8E24AA',
  '#4E342E',
  '#90A4AE',
  '#FF4081',
  '#FF6E40',
  '#AEEA00',
  '#304FFE',
  '#7C4DFF',
  '#1DE9B6',
  '#CFD8DC',
  '#F8BBD0',
  '#FFCCBC',
  '#F0F4C3',
  '#9FA8DA',
  '#D1C4E9',
  '#B2DFDB',
] as const;

/** Keep's white: the paper's own colour, so white ink covers without a trace. */
export const DRAWING_WHITE = '#FAFAFA';

/** The panel's eight size dots, by diameter. The lines they stand for: `INK_WIDTHS`. */
export const DRAWING_SIZES = [2, 4, 8, 12, 16, 20, 24, 28] as const;

/** What Keep calls them ("Size 1" … "Size 20"): names, not the dots' diameters. */
export const DRAWING_SIZE_NAMES = [1, 2, 3, 4, 8, 12, 16, 20] as const;

/**
 * How wide Keep draws at each size (measured on keep.google.com, DPR 1). The
 * marker and the highlighter draw exactly this; the pen draws a share of it.
 */
export const INK_WIDTHS = [2.5, 3.5, 7, 12, 19, 28.5, 40, 53.5] as const;

/** Keep's defaults: black pen, red marker, yellow highlighter. */
export const TOOL_DEFAULTS: Record<DrawingTool, { color: string; sizeIndex: number }> = {
  pen: { color: '#000000', sizeIndex: 1 },
  marker: { color: '#FF5252', sizeIndex: 1 },
  highlighter: { color: '#FFBC00', sizeIndex: 3 },
};

/**
 * Keep draws its ink tools in two tones, a #424242 body and a cap in the
 * tool's own colour, and fades the whole glyph: 87% once picked, 54% at rest.
 * At 54% the body reads #999999 on the white bar, under the 3:1 a control's
 * glyph needs (WCAG 1.4.11), so a resting glyph here keeps 56.6%: #949494, the
 * lightest grey that still reaches 3:1.
 */
export function inkGlyphOpacity(selected: boolean): number {
  return selected ? 0.87 : 0.566;
}

/** Keep's drawing paper, on the screen and in the pictures made of a page. */
export const DRAWING_CANVAS_BG = '#FAFAFA';

/**
 * The stroke's centre line as it is drawn, quadratics through the midpoints of
 * its points, cut into straight steps nobody can see (and its widths with it).
 */
function smoothLine(
  points: readonly number[],
  widths?: readonly number[],
): { points: number[]; widths: number[] } {
  const n = points.length / 2;
  const x = (i: number) => points[i * 2] ?? 0;
  const y = (i: number) => points[i * 2 + 1] ?? 0;
  const w = (i: number) => widths?.[i] ?? 0;
  const line = { points: [x(0), y(0)], widths: [w(0)] };
  let [fromX, fromY, fromW] = [x(0), y(0), w(0)];
  for (let i = 1; i < n - 1; i++) {
    const toX = (x(i) + x(i + 1)) / 2;
    const toY = (y(i) + y(i + 1)) / 2;
    const toW = (w(i) + w(i + 1)) / 2;
    // A step of 1/k strays from the curve by bend / 4k²; 0.05px holds at 2× too.
    const bend = Math.hypot(fromX - 2 * x(i) + toX, fromY - 2 * y(i) + toY);
    const steps = Math.min(24, Math.max(1, Math.ceil(Math.sqrt(bend * 5))));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
      line.points.push(a * fromX + b * x(i) + c * toX, a * fromY + b * y(i) + c * toY);
      line.widths.push(a * fromW + b * w(i) + c * toW);
    }
    [fromX, fromY, fromW] = [toX, toY, toW];
  }
  if (n > 1) {
    line.points.push(x(n - 1), y(n - 1));
    line.widths.push(w(n - 1));
  }
  return line;
}

/**
 * A line whose width changes: every step is the hull of the two round tips it
 * runs between, all wound the same way, so one fill is their union.
 */
function swellingPath(stroke: DrawingStroke): Path2D {
  const { points, widths } = smoothLine(stroke.points, stroke.widths);
  const path = new Path2D();
  for (let i = 0; i + 1 < widths.length || i === 0; i++) {
    const [ax, ay, a] = [points[i * 2] ?? 0, points[i * 2 + 1] ?? 0, (widths[i] ?? 0) / 2];
    const bx = points[i * 2 + 2] ?? ax;
    const by = points[i * 2 + 3] ?? ay;
    const b = (widths[i + 1] ?? 0) / 2;
    const length = Math.hypot(bx - ax, by - ay);
    if (length <= Math.abs(a - b)) {
      const [cx, cy, r] = a > b ? [ax, ay, a] : [bx, by, b];
      path.moveTo(cx + r, cy);
      path.arc(cx, cy, r, 0, Math.PI * 2);
      continue;
    }
    const heading = Math.atan2(by - ay, bx - ax);
    const spread = Math.acos((a - b) / length);
    path.moveTo(ax + a * Math.cos(heading + spread), ay + a * Math.sin(heading + spread));
    path.arc(ax, ay, a, heading + spread, heading - spread + Math.PI * 2);
    path.arc(bx, by, b, heading - spread, heading + spread);
    path.closePath();
  }
  return path;
}

function polygonsPath(polygons: readonly InkPolygon[]): Path2D {
  const path = new Path2D();
  for (const polygon of polygons) {
    path.moveTo(polygon[0] ?? 0, polygon[1] ?? 0);
    for (let i = 2; i + 1 < polygon.length; i += 2) {
      path.lineTo(polygon[i] ?? 0, polygon[i + 1] ?? 0);
    }
    path.closePath();
  }
  return path;
}

/** The outlines a stroke is filled with, kept because every pan and zoom repaints the page. */
const shapes = new WeakMap<DrawingStroke, { points: number; paths: Path2D[] }>();

function strokeShape(s: DrawingStroke): Path2D[] {
  const kept = shapes.get(s);
  if (kept?.points === s.points.length) return kept.paths;
  const paths =
    s.tool === 'highlighter'
      ? flatStroke(smoothLine(s.points).points, s.size).map(polygonsPath)
      : [swellingPath(s)];
  shapes.set(s, { points: s.points.length, paths });
  return paths;
}

/**
 * Paint one stroke as Keep's tool does: the highlighter with a flat tip whose
 * ink darkens where it crosses itself, the pen with a line that swells, the
 * marker (and a pen stroke from before the pen swelled) as one even path.
 */
export function drawStroke(ctx: CanvasRenderingContext2D, s: DrawingStroke): void {
  const pts = s.points;
  if (pts.length < 2) return;
  ctx.save();
  ctx.globalAlpha = TOOL_ALPHA[s.tool];
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  if (s.tool === 'highlighter' || s.widths) {
    for (const path of strokeShape(s)) ctx.fill(path);
  } else {
    ctx.lineWidth = s.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0] ?? 0, pts[1] ?? 0);
    // A lone point still leaves its dot: a line that goes nowhere has caps.
    if (pts.length === 2) ctx.lineTo(pts[0] ?? 0, pts[1] ?? 0);
    let i = 2;
    for (; i < pts.length - 2; i += 2) {
      const mx = ((pts[i] ?? 0) + (pts[i + 2] ?? 0)) / 2;
      const my = ((pts[i + 1] ?? 0) + (pts[i + 3] ?? 0)) / 2;
      ctx.quadraticCurveTo(pts[i] ?? 0, pts[i + 1] ?? 0, mx, my);
    }
    ctx.lineTo(pts[pts.length - 2] ?? 0, pts[pts.length - 1] ?? 0);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly DrawingStroke[]) {
  for (const s of strokes) drawStroke(ctx, s);
}

/**
 * The faint edge Keep's ink engine shades round the page, in both themes
 * (measured at DPR 1 on a fresh 1440×844 page: the outermost columns read
 * 206 and 231 on the left, 234 and 205 on the right over the #fafafa paper,
 * the last row 224, the first 241). Drawn in page pixels, on screen only:
 * exports and saved renders leave it out, as Keep's do.
 */
export function drawPageEdge(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  const band = (x: number, y: number, bw: number, bh: number, alpha: number) => {
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    ctx.fillRect(x, y, bw, bh);
  };
  band(0, 0, w, 1, 0.036);
  band(0, h - 1, w, 1, 0.104);
  band(0, 0, 1, h, 0.176);
  band(1, 0, 1, h, 0.076);
  band(w - 2, 0, 1, h, 0.064);
  band(w - 1, 0, 1, h, 0.18);
  ctx.restore();
}

/** Keep's paper patterns: squares / dots / rules in light grey. */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  background: DrawingBackground,
  w: number,
  h: number,
): void {
  if (background === 'none') return;
  const step = background === 'rules' ? DRAWING_GRID.stepRules : DRAWING_GRID.step;
  ctx.save();
  ctx.strokeStyle = DRAWING_GRID.lineColor;
  ctx.fillStyle = DRAWING_GRID.dotColor;
  ctx.lineWidth = 1;
  if (background === 'dots') {
    for (let y = step; y < h; y += step) {
      for (let x = step; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, DRAWING_GRID.dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    ctx.beginPath();
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
    }
    if (background === 'squares') {
      for (let x = step; x < w; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Keep's eraser removes whole strokes: true when (x,y) touches this one. */
export function strokeHitsPoint(s: DrawingStroke, x: number, y: number, radius: number): boolean {
  const pts = s.points;
  const half = (i: number) => (s.widths?.[i] ?? s.size) / 2;
  if (pts.length === 2) return Math.hypot((pts[0] ?? 0) - x, (pts[1] ?? 0) - y) <= radius + half(0);
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const r = radius + Math.max(half(i / 2), half(i / 2 + 1));
    if (segDist(x, y, pts[i] ?? 0, pts[i + 1] ?? 0, pts[i + 2] ?? 0, pts[i + 3] ?? 0) <= r) {
      return true;
    }
  }
  return false;
}

/** Ray casting against a closed flat polygon [x0, y0, x1, y1, …]. */
export function pointInPolygon(poly: readonly number[], x: number, y: number): boolean {
  const n = Math.floor(poly.length / 2);
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2] ?? 0;
    const yi = poly[i * 2 + 1] ?? 0;
    const xj = poly[j * 2] ?? 0;
    const yj = poly[j * 2 + 1] ?? 0;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The lasso takes a stroke only when the loop encloses all of it — the same
 * bargain Keep makes: circle what you mean, and half-crossed neighbours stay
 * put. The polygon's own box rejects most candidates before any ray casting.
 */
export function strokesInPolygon(
  strokes: readonly DrawingStroke[],
  poly: readonly number[],
): DrawingStroke[] {
  if (poly.length < 6) return [];
  let pl = Number.POSITIVE_INFINITY;
  let pt = Number.POSITIVE_INFINITY;
  let pr = Number.NEGATIVE_INFINITY;
  let pb = Number.NEGATIVE_INFINITY;
  for (let i = 0; i + 1 < poly.length; i += 2) {
    pl = Math.min(pl, poly[i] ?? 0);
    pr = Math.max(pr, poly[i] ?? 0);
    pt = Math.min(pt, poly[i + 1] ?? 0);
    pb = Math.max(pb, poly[i + 1] ?? 0);
  }
  const picked: DrawingStroke[] = [];
  for (const s of strokes) {
    let outside = s.points.length < 2;
    for (let i = 0; !outside && i + 1 < s.points.length; i += 2) {
      const x = s.points[i] ?? 0;
      const y = s.points[i + 1] ?? 0;
      outside = x < pl || x > pr || y < pt || y > pb;
    }
    if (outside) continue;
    let all = true;
    for (let i = 0; all && i + 1 < s.points.length; i += 2) {
      all = pointInPolygon(poly, s.points[i] ?? 0, s.points[i + 1] ?? 0);
    }
    if (all) picked.push(s);
  }
  return picked;
}

/** Move a stroke in place (the lasso drag; undo replays it backwards). */
export function translateStroke(s: DrawingStroke, dx: number, dy: number): void {
  for (let i = 0; i + 1 < s.points.length; i += 2) {
    s.points[i] = (s.points[i] ?? 0) + dx;
    s.points[i + 1] = (s.points[i + 1] ?? 0) + dy;
  }
  shapes.delete(s);
  jsonLengths.delete(s);
}

/** Selection chrome is measured in screen pixels, so the zoom divides out. */
const SELECTION_INK = '#1a73e8';

export function drawLassoPath(
  ctx: CanvasRenderingContext2D,
  poly: readonly number[],
  scale: number,
): void {
  if (poly.length < 4) return;
  ctx.save();
  ctx.setLineDash([6 / scale, 4 / scale]);
  ctx.lineWidth = 1.5 / scale;
  ctx.strokeStyle = SELECTION_INK;
  ctx.beginPath();
  ctx.moveTo(poly[0] ?? 0, poly[1] ?? 0);
  for (let i = 2; i + 1 < poly.length; i += 2) ctx.lineTo(poly[i] ?? 0, poly[i + 1] ?? 0);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function drawSelectionBox(
  ctx: CanvasRenderingContext2D,
  box: { left: number; top: number; right: number; bottom: number },
  scale: number,
): void {
  const pad = 6 / scale;
  ctx.save();
  ctx.setLineDash([5 / scale, 4 / scale]);
  ctx.lineWidth = 1.5 / scale;
  ctx.strokeStyle = SELECTION_INK;
  ctx.fillStyle = 'rgba(26, 115, 232, 0.08)';
  const x = box.left - pad;
  const y = box.top - pad;
  const w = box.right - box.left + pad * 2;
  const h = box.bottom - box.top + pad * 2;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
}

/** Ink bounding box (stroke widths included), or null for an empty page. */
export function inkBounds(
  strokes: readonly DrawingStroke[],
): { left: number; top: number; right: number; bottom: number } | null {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const s of strokes) {
    for (let i = 0; i + 1 < s.points.length; i += 2) {
      const half = (s.widths?.[i / 2] ?? s.size) / 2;
      const x = s.points[i] ?? 0;
      const y = s.points[i + 1] ?? 0;
      left = Math.min(left, x - half);
      top = Math.min(top, y - half);
      right = Math.max(right, x + half);
      bottom = Math.max(bottom, y + half);
    }
  }
  return left === Number.POSITIVE_INFINITY ? null : { left, top, right, bottom };
}

/** Keep's paper goes on for four fifths of a window under the ink (MATRIX DRAW-08). */
export const PAPER_ROOM = 0.8;

/**
 * What a note shows of a blank page, as Keep frames it: the whole width, from a
 * tenth of it above the ink, as high as the page with its `room` under the ink,
 * and never more than twice as high as wide.
 */
export function pictureFrame(
  { width, height, strokes }: Pick<DrawingData, 'width' | 'height' | 'strokes'>,
  room: number,
): { top: number; height: number } {
  const ink = inkBounds(strokes);
  if (!ink) return { top: 0, height: Math.min(height, width * 2) };
  return {
    top: Math.max(0, Math.floor(ink.top - width / 10)),
    height: Math.round(Math.min(Math.max(height, ink.bottom + room), width * 2)),
  };
}

const jsonLengths = new WeakMap<DrawingStroke, number>();

/** About how many bytes the strokes take on their way to the server. */
export function inkBytes(strokes: readonly DrawingStroke[]): number {
  let bytes = 0;
  for (const s of strokes) {
    let length = jsonLengths.get(s);
    if (length === undefined) {
      length = JSON.stringify(s).length + 1;
      jsonLengths.set(s, length);
    }
    bytes += length;
  }
  return bytes;
}

export interface DrawingRender {
  blob: Blob;
  mime: string;
  ext: string;
  width: number;
  height: number;
}

/** A blank page's picture is drawn at 2×, up to this many pixels across. */
const PICTURE_WIDTH_MAX = 1600;
/** The largest canvas every browser still turns into a file (Safari on a phone). */
const CANVAS_PIXELS_MAX = 16_000_000;

/** The page from `top` down, on Keep's paper. As on Keep, a picture leaves the ruling out. */
async function drawPage(
  data: DrawingData,
  photo: CanvasImageSource | null,
  { top, height, scale }: { top: number; height: number; scale: number },
): Promise<DrawingRender> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(data.width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d unavailable');
  ctx.scale(scale, scale);
  ctx.translate(0, -top);
  ctx.fillStyle = DRAWING_CANVAS_BG;
  ctx.fillRect(0, top, data.width, height);
  if (photo) ctx.drawImage(photo, 0, 0, data.width, data.height);
  drawStrokes(ctx, data.strokes);

  const mime = photo ? 'image/jpeg' : 'image/png';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (out) => (out ? resolve(out) : reject(new Error('drawing export failed'))),
      mime,
      photo ? 0.9 : undefined,
    );
  });
  const { width: pixels, height: rows } = canvas;
  return { blob, mime, ext: photo ? 'jpg' : 'png', width: pixels, height: rows };
}

/**
 * The picture a note shows of a drawing.
 *
 * Ink on a photo is the whole page at 1×, because the page *is* the photo:
 * cropping would hand the note a fragment of the picture, doubling it would
 * only invent pixels, and JPEG is what a photograph belongs in — as a PNG the
 * same composite costs megabytes of somebody's quota.
 */
export function renderDrawing(
  data: DrawingData,
  photo: CanvasImageSource | null,
  room: number,
): Promise<DrawingRender> {
  return photo
    ? drawPage(data, photo, { top: 0, height: data.height, scale: 1 })
    : drawPage(data, null, {
        ...pictureFrame(data, room),
        scale: Math.min(2, PICTURE_WIDTH_MAX / data.width),
      });
}

/** "Export as image": the page from corner to corner, as on Keep. */
export function exportDrawing(
  data: DrawingData,
  photo: CanvasImageSource | null,
): Promise<DrawingRender> {
  const most = Math.sqrt(CANVAS_PIXELS_MAX / (data.width * data.height));
  return drawPage(data, photo, {
    top: 0,
    height: data.height,
    scale: Math.min(photo ? 1 : 2, most),
  });
}
