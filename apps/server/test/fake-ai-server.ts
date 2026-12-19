import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Words that mean the same thing to the fake embedding model. A note and a
 * query that share a concept but no word land close together — the property
 * semantic search exists for — and the arithmetic stays deterministic.
 */
const CONCEPTS = [
  ['bathroom', 'shower', 'tiles', 'tile', 'grout', 'plumber', 'sink', 'toilet', 'bath'],
  ['renovation', 'remodel', 'repair', 'fix', 'renovate', 'redo'],
  ['groceries', 'grocery', 'milk', 'eggs', 'bread', 'cheese', 'supermarket', 'food'],
  ['travel', 'trip', 'flight', 'hotel', 'passport', 'vacation', 'beach'],
];
const HASH_DIMS = 16;

/** One unit per concept word; every other word adds a little noise in a hashed bucket. */
export function fakeEmbedding(text: string): number[] {
  const v = new Array<number>(CONCEPTS.length + HASH_DIMS).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const concept = CONCEPTS.findIndex((words) => words.includes(word));
    if (concept >= 0) v[concept] = (v[concept] as number) + 1;
    else {
      let h = 0;
      for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      const i = CONCEPTS.length + (h % HASH_DIMS);
      v[i] = (v[i] as number) + 0.15;
    }
  }
  return v;
}

export interface Recorded {
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown>;
}

export interface FakeAi {
  /** `http://127.0.0.1:<port>/v1` — what AI_BASE_URL points at. */
  baseUrl: string;
  requests: Recorded[];
  /** Answer the next `times` requests with this status (0 = forever). */
  failWith: (status: number, times?: number) => void;
  /** Never answer until closed (a wedged provider). */
  hang: (on: boolean) => void;
  /** The chat answer, from the request body. */
  chatReply: (reply: (body: Record<string, unknown>) => string) => void;
  /** Every text this server has been sent, joined (to assert what never left). */
  sentText: () => string;
  reset: () => void;
  close: () => Promise<void>;
}

/** An OpenAI-compatible HTTP server: `/v1/chat/completions` and `/v1/embeddings`. */
export function startFakeAi(): Promise<FakeAi> {
  const requests: Recorded[] = [];
  let failStatus = 0;
  let failTimes = 0;
  let hanging = false;
  let reply: (body: Record<string, unknown>) => string = () => 'Fake answer';
  const held: http.ServerResponse[] = [];

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      requests.push({ path: req.url ?? '', headers: req.headers, body });
      if (hanging) {
        held.push(res);
        return;
      }
      if (failStatus !== 0) {
        if (failTimes > 0 && --failTimes === 0) {
          const status = failStatus;
          failStatus = 0;
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'fake failure' } }));
          return;
        }
        res.writeHead(failStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'fake failure' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      if (req.url === '/v1/embeddings') {
        const input = body.input as string[];
        res.end(
          JSON.stringify({
            data: input.map((text, index) => ({ index, embedding: fakeEmbedding(text) })),
          }),
        );
      } else if (req.url === '/v1/chat/completions') {
        res.end(JSON.stringify({ choices: [{ message: { content: reply(body) } }] }));
      } else {
        res.writeHead(404).end();
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}/v1`,
        requests,
        failWith: (status, times = 0) => {
          failStatus = status;
          failTimes = times;
        },
        hang: (on) => {
          hanging = on;
          if (!on) for (const res of held.splice(0)) res.destroy();
        },
        chatReply: (fn) => {
          reply = fn;
        },
        sentText: () => JSON.stringify(requests.map((r) => r.body)),
        reset: () => {
          requests.length = 0;
          failStatus = 0;
          failTimes = 0;
          hanging = false;
          reply = () => 'Fake answer';
        },
        close: () =>
          new Promise((done) => {
            for (const res of held.splice(0)) res.destroy();
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}
