/** The first and the last byte of a part, both included. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * The part of a file a `Range` header asks for (RFC 9110 §14.2). Null is the
 * whole file, also for what this server does not take: several parts at once,
 * another unit, an end before its start. `'none'` when the file ends before it.
 */
export function requestedRange(
  header: string | undefined,
  size: number,
): ByteRange | 'none' | null {
  const [, from = '', to = ''] = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '') ?? [];
  if (from === '') {
    if (to === '') return null;
    const last = Math.min(Number(to), size);
    return last === 0 ? 'none' : { start: size - last, end: size - 1 };
  }
  const start = Number(from);
  if (to !== '' && Number(to) < start) return null;
  if (start >= size) return 'none';
  return { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) };
}
