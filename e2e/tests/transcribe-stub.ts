import { createServer } from 'node:http';

/**
 * A stand-in for an OpenAI-compatible transcription server (whisper.cpp's,
 * faster-whisper-server…): `POST /v1/audio/transcriptions` answers
 * `{ "text": STUB_TRANSCRIPT }`. `POST /__mode/fail` makes it answer 500 until
 * `POST /__mode/ok`, so a spec can watch a failure and its retry.
 * Run with `node e2e/tests/transcribe-stub.ts` (Node strips the types); the
 * port and the words come from the environment the Playwright config passes
 * (media-env.ts), since this file runs outside the TypeScript build.
 */
const PORT = Number(process.env.TRANSCRIBE_STUB_PORT ?? '3009');
const STUB_TRANSCRIPT = process.env.TRANSCRIBE_STUB_TEXT ?? 'Comprar pitanga madura amanhã';
let failing = false;

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    const url = req.url ?? '/';
    if (req.method === 'GET' && url === '/healthz') {
      res.writeHead(200).end('ok');
    } else if (req.method === 'POST' && url.startsWith('/__mode/')) {
      failing = url === '/__mode/fail';
      res.writeHead(204).end();
    } else if (req.method === 'POST' && url === '/v1/audio/transcriptions') {
      const body = Buffer.concat(chunks).toString('latin1');
      if (failing || !body.includes('name="file"')) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'stub engine failure' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ text: STUB_TRANSCRIPT }));
    } else {
      res.writeHead(404).end();
    }
  });
});

server.listen(PORT, '127.0.0.1');
