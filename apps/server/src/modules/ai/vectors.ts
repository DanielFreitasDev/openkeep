/**
 * Vector helpers for embeddings kept as `bytea`: little-endian float32,
 * L2-normalized on the way in, so a dot product is the cosine similarity.
 */

/** Unit length, as float32. A zero vector stays zero (it matches nothing). */
export function normalize(vector: readonly number[]): Float32Array {
  let sum = 0;
  for (const x of vector) sum += x * x;
  const norm = Math.sqrt(sum);
  const out = new Float32Array(vector.length);
  if (norm === 0) return out;
  for (let i = 0; i < vector.length; i++) out[i] = (vector[i] as number) / norm;
  return out;
}

export function encodeVector(vector: Float32Array): Buffer {
  const buf = Buffer.alloc(vector.length * 4);
  for (let i = 0; i < vector.length; i++) buf.writeFloatLE(vector[i] as number, i * 4);
  return buf;
}

export function decodeVector(buf: Buffer): Float32Array {
  const out = new Float32Array(buf.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = buf.readFloatLE(i * 4);
  return out;
}

/** Cosine similarity of two normalized vectors; 0 when the dimensions differ. */
export function dot(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number);
  return sum;
}

/**
 * Reciprocal rank fusion: each list votes 1 / (k + rank) for its items, rank
 * counted from 1, and the sums decide the order. Rank-only on purpose — a
 * ts_rank and a cosine are on scales that cannot be added, while positions
 * can. k = 60 is the constant from the original paper (Cormack et al., 2009).
 * Ties keep the first list's order.
 */
export function reciprocalRankFusion(lists: readonly (readonly string[])[], k = 60): string[] {
  const scores = new Map<string, number>();
  const firstSeen = new Map<string, number>();
  let seen = 0;
  for (const list of lists) {
    list.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
      if (!firstSeen.has(id)) firstSeen.set(id, seen++);
    });
  }
  return [...scores.keys()].sort(
    (a, b) =>
      (scores.get(b) as number) - (scores.get(a) as number) ||
      (firstSeen.get(a) as number) - (firstSeen.get(b) as number),
  );
}
