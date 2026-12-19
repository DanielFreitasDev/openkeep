import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SentryEvent } from '../src/lib/error-reporting.js';

export interface IngestedEvent {
  path: string;
  authHeader: string;
  /** The envelope's third line: the event itself. */
  event: SentryEvent;
  /** Everything that arrived, verbatim, for "this string never left" assertions. */
  raw: string;
}

/**
 * A stand-in for a Sentry/GlitchTip ingest endpoint. It records every envelope
 * and answers 200, or hangs up when asked to play a dead server.
 */
export async function startFakeIngest() {
  const events: IngestedEvent[] = [];
  let mode: 'ok' | 'down' = 'ok';
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (mode === 'down') {
        req.socket.destroy();
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const lines = raw.split('\n');
      events.push({
        path: req.url ?? '',
        authHeader: String(req.headers['x-sentry-auth'] ?? ''),
        event: JSON.parse(lines[2] ?? '{}'),
        raw,
      });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    dsn: `http://testkey@127.0.0.1:${port}/42`,
    events,
    /** Simulate an endpoint that is down: connections are cut mid-request. */
    setDown: (down: boolean) => {
      mode = down ? 'down' : 'ok';
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
