import { deflateSync } from 'node:zlib';
import type { DrawingData, DrawingStroke } from '@openkeep/shared';
import { DRAWING_GRID, flatStroke, type InkPolygon, TOOL_ALPHA } from '@openkeep/shared';

/**
 * A PNG render of a drawing's vectors, without a canvas.
 *
 * The browser editor uploads the picture its own canvas already drew; an agent
 * composing strokes through MCP has no canvas, and the API stores the render
 * beside the vectors rather than deriving one. So the strokes are rasterized
 * here — the same geometry the editor paints (the pen's changing width, the
 * highlighter's flat tip, per-tool alpha, Keep's paper patterns), just resolved
 * per pixel instead of by a 2D context. Deliberately plain: no curve smoothing,
 * because the smoothing the editor applies is a live-input concern and an
 * authored stroke is already the shape it meant.
 */

/** Two round tips and the straight edges between them. */
interface Capsule {
  ax: number;
  ay: number;
  a: number;
  bx: number;
  by: number;
  b: number;
}

/** Signed distance from a point to a capsule's edge, negative inside. */
function capsuleDistance(px: number, py: number, c: Capsule): number {
  const dx = c.bx - c.ax;
  const dy = c.by - c.ay;
  const length = Math.hypot(dx, dy);
  const taper = c.a - c.b;
  if (length <= Math.abs(taper)) {
    return Math.min(Math.hypot(px - c.ax, py - c.ay) - c.a, Math.hypot(px - c.bx, py - c.by) - c.b);
  }
  // Along the axis and away from it, from the first tip.
  const along = ((px - c.ax) * dx + (py - c.ay) * dy) / length;
  const away = Math.abs((px - c.ax) * dy - (py - c.ay) * dx) / length;
  // The straight edge leans by the taper; past its ends, the tips take over.
  const lean = taper / length;
  const upright = Math.sqrt(1 - lean * lean);
  const onEdge = along * upright - away * lean;
  if (onEdge < 0) return Math.hypot(along, away) - c.a;
  if (onEdge > length * upright) return Math.hypot(along - length, away) - c.b;
  return along * lean + away * upright - c.a;
}

interface Canvas {
  width: number;
  height: number;
  /** RGB, 3 bytes per pixel — a drawing's paper is opaque, so no alpha plane. */
  rgb: Uint8ClampedArray;
}

function paper(width: number, height: number): Canvas {
  const rgb = new Uint8ClampedArray(width * height * 3);
  rgb.fill(255);
  return { width, height, rgb };
}

/** `#rrggbb` → components. Any other spelling is refused by the zod schema. */
function parseHex(color: string): [number, number, number] {
  return [
    Number.parseInt(color.slice(1, 3), 16),
    Number.parseInt(color.slice(3, 5), 16),
    Number.parseInt(color.slice(5, 7), 16),
  ];
}

/** Source-over of one colour onto a pixel at the given coverage (0…1). */
function blend(canvas: Canvas, index: number, rgb: [number, number, number], alpha: number): void {
  if (alpha <= 0) return;
  const base = index * 3;
  for (let channel = 0; channel < 3; channel++) {
    const existing = canvas.rgb[base + channel] ?? 255;
    const ink = rgb[channel] ?? 0;
    canvas.rgb[base + channel] = existing + (ink - existing) * alpha;
  }
}

function drawGrid(canvas: Canvas, background: DrawingData['background']): void {
  if (background === 'none') return;
  const { width, height } = canvas;
  const step = background === 'rules' ? DRAWING_GRID.stepRules : DRAWING_GRID.step;
  const ink: [number, number, number] = [0, 0, 0];

  if (background === 'dots') {
    const radius = DRAWING_GRID.dotRadius;
    const reach = Math.ceil(radius + 1);
    for (let cy = step; cy < height; cy += step) {
      for (let cx = step; cx < width; cx += step) {
        for (let y = Math.max(0, cy - reach); y <= Math.min(height - 1, cy + reach); y++) {
          for (let x = Math.max(0, cx - reach); x <= Math.min(width - 1, cx + reach); x++) {
            const coverage = Math.min(
              1,
              Math.max(0, radius + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)),
            );
            blend(canvas, y * width + x, ink, coverage * 0.18);
          }
        }
      }
    }
    return;
  }

  // A hairline sits on the pixel the browser's `+ 0.5` offset lands it on.
  for (let y = step; y < height; y += step) {
    for (let x = 0; x < width; x++) blend(canvas, y * width + x, ink, 0.12);
  }
  if (background === 'squares') {
    for (let x = step; x < width; x += step) {
      for (let y = 0; y < height; y++) blend(canvas, y * width + x, ink, 0.12);
    }
  }
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The pixels a shape can touch, clipped to the page; null when it misses it. */
function pixelsOf(canvas: Canvas, xs: number[], ys: number[], reach: number): Box | null {
  const box = {
    left: Math.max(0, Math.floor(Math.min(...xs) - reach)),
    top: Math.max(0, Math.floor(Math.min(...ys) - reach)),
    right: Math.min(canvas.width - 1, Math.ceil(Math.max(...xs) + reach)),
    bottom: Math.min(canvas.height - 1, Math.ceil(Math.max(...ys) + reach)),
  };
  return box.left > box.right || box.top > box.bottom ? null : box;
}

/**
 * Paint what the mask holds, once, and wipe it for the next shape. Compositing
 * piece by piece instead would darken every joint of a translucent stroke.
 */
function composite(
  canvas: Canvas,
  mask: Uint16Array,
  touched: readonly Box[],
  stroke: DrawingStroke,
  coverage: (value: number) => number,
): void {
  if (touched.length === 0) return;
  const rgb = parseHex(stroke.color);
  const alpha = TOOL_ALPHA[stroke.tool];
  const left = touched.reduce((edge, box) => Math.min(edge, box.left), canvas.width);
  const right = touched.reduce((edge, box) => Math.max(edge, box.right), 0);
  const top = touched.reduce((edge, box) => Math.min(edge, box.top), canvas.height);
  const bottom = touched.reduce((edge, box) => Math.max(edge, box.bottom), 0);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const index = y * canvas.width + x;
      const value = mask[index] ?? 0;
      if (value === 0) continue;
      blend(canvas, index, rgb, coverage(value) * alpha);
      mask[index] = 0;
    }
  }
}

/** The pen and the marker: a chain of capsules, as wide at each point as the stroke is there. */
function drawRoundStroke(canvas: Canvas, mask: Uint16Array, stroke: DrawingStroke): void {
  const { points, widths, size } = stroke;
  const radius = (i: number) => (widths?.[i] ?? size) / 2;
  const touched: Box[] = [];
  // A lone point is a dot; otherwise every consecutive pair is a capsule.
  const segments = Math.max(1, points.length / 2 - 1);
  for (let s = 0; s < segments; s++) {
    const end = points.length === 2 ? s : s + 1;
    const capsule: Capsule = {
      ax: points[s * 2] ?? 0,
      ay: points[s * 2 + 1] ?? 0,
      a: radius(s),
      bx: points[end * 2] ?? 0,
      by: points[end * 2 + 1] ?? 0,
      b: radius(end),
    };
    const reach = Math.max(capsule.a, capsule.b) + 1;
    const box = pixelsOf(canvas, [capsule.ax, capsule.bx], [capsule.ay, capsule.by], reach);
    if (!box) continue;
    touched.push(box);
    for (let y = box.top; y <= box.bottom; y++) {
      for (let x = box.left; x <= box.right; x++) {
        const covered = Math.min(1, 0.5 - capsuleDistance(x + 0.5, y + 0.5, capsule));
        if (covered <= 0) continue;
        const index = y * canvas.width + x;
        mask[index] = Math.max(mask[index] ?? 0, Math.round(covered * 255));
      }
    }
  }
  composite(canvas, mask, touched, stroke, (value) => value / 255);
}

/** Sixteen samples to a pixel: polygons that share an edge then leave no seam. */
const SAMPLES = [0.125, 0.375, 0.625, 0.875];
const ALL_SAMPLES = 0xffff;

function countSamples(bits: number): number {
  let count = 0;
  for (let rest = bits; rest; rest &= rest - 1) count++;
  return count;
}

/** How far a point is inside a polygon (all wound the same way); negative outside. */
function depthIn(polygon: InkPolygon, px: number, py: number): number {
  let depth = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polygon.length; i += 2) {
    const j = (i + 2) % polygon.length;
    const [ax, ay] = [polygon[i] ?? 0, polygon[i + 1] ?? 0];
    const [dx, dy] = [(polygon[j] ?? 0) - ax, (polygon[j + 1] ?? 0) - ay];
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    depth = Math.min(depth, (dx * (py - ay) - dy * (px - ax)) / length);
  }
  return depth;
}

/** The highlighter: each stretch is painted once, so only a real crossing darkens. */
function drawFlatStroke(canvas: Canvas, mask: Uint16Array, stroke: DrawingStroke): void {
  for (const stretch of flatStroke(stroke.points, stroke.size)) {
    const touched: Box[] = [];
    for (const polygon of stretch) {
      const xs = polygon.filter((_, i) => i % 2 === 0);
      const ys = polygon.filter((_, i) => i % 2 === 1);
      const box = pixelsOf(canvas, xs, ys, 1);
      if (!box) continue;
      touched.push(box);
      for (let y = box.top; y <= box.bottom; y++) {
        for (let x = box.left; x <= box.right; x++) {
          const depth = depthIn(polygon, x + 0.5, y + 0.5);
          if (depth < -0.71) continue;
          let bits = 0;
          if (depth > 0.71) bits = ALL_SAMPLES;
          else {
            for (let s = 0; s < 16; s++) {
              const inside = depthIn(
                polygon,
                x + (SAMPLES[s % 4] ?? 0),
                y + (SAMPLES[s >> 2] ?? 0),
              );
              if (inside >= -1e-9) bits |= 1 << s;
            }
          }
          const index = y * canvas.width + x;
          mask[index] = (mask[index] ?? 0) | bits;
        }
      }
    }
    composite(canvas, mask, touched, stroke, (bits) => countSamples(bits) / 16);
  }
}

function drawStroke(canvas: Canvas, mask: Uint16Array, stroke: DrawingStroke): void {
  if (stroke.points.length < 2) return;
  if (stroke.tool === 'highlighter') drawFlatStroke(canvas, mask, stroke);
  else drawRoundStroke(canvas, mask, stroke);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Minimal 8-bit truecolour PNG: every scanline filtered as `None`. */
function encodePng(canvas: Canvas): Buffer {
  const { width, height, rgb } = canvas;
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour
  header[10] = 0; // deflate
  header[11] = 0; // adaptive filtering
  header[12] = 0; // no interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Pixel budget: past this, rasterizing is slower than the request is worth and
 * the caller is better off sending a render it already has. Generous enough
 * that no hand-authored drawing reaches it.
 */
const MAX_PIXEL_WORK = 120_000_000;

function estimateWork(drawing: DrawingData): number {
  let work = drawing.width * drawing.height;
  for (const stroke of drawing.strokes) {
    const span = Math.ceil(stroke.size) + 2;
    work += Math.max(1, (stroke.points.length - 2) / 2) * span * span;
  }
  return work;
}

/** Rasterize a drawing's vectors to a PNG the attachment routes accept. */
export function renderDrawingPng(drawing: DrawingData): Buffer {
  if (estimateWork(drawing) > MAX_PIXEL_WORK) {
    throw new Error(
      'This drawing is too large to rasterize here — pass the PNG render as png_base64 (or path) instead.',
    );
  }
  const canvas = paper(drawing.width, drawing.height);
  drawGrid(canvas, drawing.background);
  const mask = new Uint16Array(drawing.width * drawing.height);
  for (const stroke of drawing.strokes) drawStroke(canvas, mask, stroke);
  return encodePng(canvas);
}
