/**
 * Three-way merge of a note field edited on two devices (DECISIONS #75).
 *
 * Measured on keep.google.com (2026-12-19, one note open in two tabs, one of
 * them offline): edits to different parts of the text both survive, and edits
 * to the same part keep both texts — the device that syncs later first, then
 * what the server already had — with no dialog. This reproduces that rule, but
 * for a text that has all of the other: it is kept alone.
 *
 * The text is cut into tokens (a whole tag, an entity, a word, a run of
 * whitespace, any other single character), so a merge never splits a tag in
 * two and a change is never smaller than a word. Each side is diffed against
 * the common base (Myers, O((N+M)·D)); changes that touch the same stretch of
 * the base are a conflict and keep both sides, device first.
 */

/** Past this many differing tokens the diff gives up and the whole field is one change. */
const MAX_EDIT_DISTANCE = 2000;

const TOKEN_RE = /<[^>]*>|&[#a-zA-Z0-9]+;|[\p{L}\p{N}_]+|\s+|[\s\S]/gu;

export function tokenizeForMerge(text: string): string[] {
  return text.match(TOKEN_RE) ?? [];
}

/** A stretch of the base `[oStart, oEnd)` that one side replaced with `[xStart, xEnd)`. */
interface Hunk {
  oStart: number;
  oEnd: number;
  xStart: number;
  xEnd: number;
}

/**
 * Myers' diff, returning the non-matching stretches. `null` when the two are
 * further apart than `MAX_EDIT_DISTANCE` (the caller then treats the whole
 * field as changed).
 */
function diffHunks(a: string[], b: string[]): Hunk[] | null {
  // Common prefix and suffix cost nothing and keep the search small.
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  ) {
    suf++;
  }
  const A = a.slice(pre, a.length - suf);
  const B = b.slice(pre, b.length - suf);
  const n = A.length;
  const m = B.length;
  if (n === 0 && m === 0) return [];
  if (n === 0 || m === 0) return [{ oStart: pre, oEnd: pre + n, xStart: pre, xEnd: pre + m }];

  const max = Math.min(n + m, MAX_EDIT_DISTANCE);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) {
        x = v[offset + k + 1]!;
      } else {
        x = v[offset + k - 1]! + 1;
      }
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
    if (found !== -1) break;
  }
  if (found === -1) return null;

  // Walk back through the trace collecting matched pairs (in reverse).
  const matches: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d--) {
    const vd = trace[d]!;
    const k = x - y;
    const prevK =
      k === -d || (k !== d && vd[offset + k - 1]! < vd[offset + k + 1]!) ? k + 1 : k - 1;
    const prevX = vd[offset + prevK]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      matches.push([x, y]);
    }
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    matches.push([x, y]);
  }
  matches.reverse();

  const hunks: Hunk[] = [];
  let ai = 0;
  let bi = 0;
  for (const [ma, mb] of [...matches, [n, m] as [number, number]]) {
    if (ma > ai || mb > bi) {
      hunks.push({ oStart: pre + ai, oEnd: pre + ma, xStart: pre + bi, xEnd: pre + mb });
    }
    ai = ma + 1;
    bi = mb + 1;
  }
  return hunks;
}

function wholeHunk(o: string[], x: string[]): Hunk[] {
  return [{ oStart: 0, oEnd: o.length, xStart: 0, xEnd: x.length }];
}

/**
 * A run of whitespace left standing between two changes is not something the
 * person kept: replacing "OKP conflict probe" with "entirely B" happens to keep
 * the spaces. Joining such changes makes "rewrote the sentence" one change, as
 * Keep treats it.
 */
function coalesce(o: string[], hunks: Hunk[]): Hunk[] {
  const out: Hunk[] = [];
  for (const h of hunks) {
    const last = out.at(-1);
    if (last && o.slice(last.oEnd, h.oStart).every((t) => /^\s+$/u.test(t))) {
      last.oEnd = h.oEnd;
      last.xEnd = h.xEnd;
    } else {
      out.push({ ...h });
    }
  }
  return out;
}

/**
 * Where a base position lands on one side, given that side's hunks: inside
 * unchanged stretches the offset is constant.
 */
function mapPosition(hunks: Hunk[], pos: number, edge: 'start' | 'end'): number {
  let delta = 0;
  for (const h of hunks) {
    // At a region's end an insertion sitting exactly there belongs to it; at
    // its start, an edit beginning there does too.
    const before = h.oEnd <= pos && (edge === 'end' ? h.oStart <= pos : h.oStart < pos);
    if (before) delta = h.xEnd - h.oEnd;
    else break;
  }
  return pos + delta;
}

interface Tagged extends Hunk {
  side: 'server' | 'device';
}

/** Closed intervals: two edits touching the same point of the base meet. */
function meets(a: { oStart: number; oEnd: number }, b: { oStart: number; oEnd: number }) {
  return a.oStart <= b.oEnd && b.oStart <= a.oEnd;
}

/** Whether a text has all that another has, in the same order. */
function holds(text: string, other: string): boolean {
  const tokens = tokenizeForMerge(other);
  let found = 0;
  for (const token of tokenizeForMerge(text)) if (token === tokens[found]) found++;
  return found === tokens.length;
}

export interface MergeResult {
  text: string;
  /** True when some stretch was changed on both sides and both texts were kept. */
  overlapped: boolean;
}

/**
 * Merge `device` (the write arriving now) into `server` (what is stored),
 * both made from `base`. Disjoint changes both apply; overlapping ones keep
 * the device's text followed by the server's, or the longer one when it holds
 * the other.
 */
export function mergeText(base: string, server: string, device: string): MergeResult {
  if (server === device) return { text: server, overlapped: false };
  if (base === server) return { text: device, overlapped: false };
  if (base === device) return { text: server, overlapped: false };
  // Neither took anything out of the base, and one has all of the other: it is
  // the later of the two, as when a second tab goes on with the first one's.
  if (holds(server, base) && holds(device, base)) {
    if (holds(server, device)) return { text: server, overlapped: false };
    if (holds(device, server)) return { text: device, overlapped: false };
  }

  const o = tokenizeForMerge(base);
  const s = tokenizeForMerge(server);
  const d = tokenizeForMerge(device);
  // Found on words, then narrowed to characters, all in character offsets.
  const sh = toChars(o, s, base, server, coalesce(o, diffHunks(o, s) ?? wholeHunk(o, s)));
  const dh = toChars(o, d, base, device, coalesce(o, diffHunks(o, d) ?? wholeHunk(o, d)));

  const all: Tagged[] = [
    ...sh.map((h) => ({ ...h, side: 'server' as const })),
    ...dh.map((h) => ({ ...h, side: 'device' as const })),
  ].sort((x, y) => x.oStart - y.oStart || x.oEnd - y.oEnd);

  // Group edits that meet into regions.
  const regions: Tagged[][] = [];
  for (const h of all) {
    const last = regions.at(-1);
    if (last) {
      const span = {
        oStart: Math.min(...last.map((r) => r.oStart)),
        oEnd: Math.max(...last.map((r) => r.oEnd)),
      };
      if (meets(span, h)) {
        last.push(h);
        continue;
      }
    }
    regions.push([h]);
  }

  let out = '';
  let overlapped = false;
  let cursor = 0;
  for (const region of regions) {
    const oStart = Math.min(...region.map((r) => r.oStart));
    const oEnd = Math.max(...region.map((r) => r.oEnd));
    out += base.slice(cursor, oStart);
    const sides = new Set(region.map((r) => r.side));
    const serverText = server.slice(mapPosition(sh, oStart, 'start'), mapPosition(sh, oEnd, 'end'));
    const deviceText = device.slice(mapPosition(dh, oStart, 'start'), mapPosition(dh, oEnd, 'end'));
    if (sides.size === 1) {
      out += sides.has('server') ? serverText : deviceText;
    } else if (holds(serverText, deviceText)) {
      out += serverText;
    } else if (holds(deviceText, serverText)) {
      out += deviceText;
    } else {
      overlapped = true;
      out += deviceText + serverText;
    }
    cursor = oEnd;
  }
  out += base.slice(cursor);
  return { text: out, overlapped };
}

/** Character offset of every token boundary: `offsets[i]` is where token `i` starts. */
function offsetsOf(tokens: string[]): number[] {
  const offsets = [0];
  for (const t of tokens) offsets.push(offsets.at(-1)! + t.length);
  return offsets;
}

/**
 * Token hunks to character hunks, each narrowed by the characters both ends
 * still share — typing "version A" straight before "original" changes the
 * word token, but only inserts nine characters. The narrowing stops at a `<`
 * or `&`, so a hunk never begins or ends inside a tag or an entity.
 */
function toChars(o: string[], x: string[], base: string, side: string, hunks: Hunk[]): Hunk[] {
  const oo = offsetsOf(o);
  const xo = offsetsOf(x);
  return hunks.map((h) => {
    let oStart = oo[h.oStart]!;
    let oEnd = oo[h.oEnd]!;
    let xStart = xo[h.xStart]!;
    let xEnd = xo[h.xEnd]!;
    while (
      oStart < oEnd &&
      xStart < xEnd &&
      base[oStart] === side[xStart] &&
      base[oStart] !== '<' &&
      base[oStart] !== '&'
    ) {
      oStart++;
      xStart++;
    }
    while (
      oEnd > oStart &&
      xEnd > xStart &&
      base[oEnd - 1] === side[xEnd - 1] &&
      base[oEnd - 1] !== '>' &&
      base[oEnd - 1] !== ';'
    ) {
      oEnd--;
      xEnd--;
    }
    return { oStart, oEnd, xStart, xEnd };
  });
}
