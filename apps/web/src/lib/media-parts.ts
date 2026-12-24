/**
 * The service worker's answer to a player, which asks for a recording in parts
 * (`bytes=…`), out of the whole `file`: the Cache API keeps nothing else. From
 * the first byte to the last, the bytes go through as they arrive.
 */
export async function partOfFile(file: Response, range: string): Promise<Response> {
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(range) ?? [];
  // The whole file is a right answer too, for what no player asks.
  if (file.status !== 200 || from === undefined) return file;
  const start = Number(from);
  const answer = (body: BodyInit | null, end: number, size: number) => {
    const headers = new Headers(file.headers);
    headers.set('content-range', `bytes ${start}-${end}/${size}`);
    headers.set('content-length', String(end - start + 1));
    return new Response(body, { status: 206, statusText: 'Partial Content', headers });
  };
  const length = Number(file.headers.get('content-length'));
  if (start === 0 && !to && length > 0) return answer(file.body, length - 1, length);
  const bytes = await file.blob();
  if (start >= bytes.size) return new Response(null, { status: 416 });
  const end = Math.min(to ? Number(to) : Number.POSITIVE_INFINITY, bytes.size - 1);
  return answer(bytes.slice(start, end + 1), end, bytes.size);
}
