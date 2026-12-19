// A stand-in OpenAI-compatible provider for the e2e suite: `POST /v1/embeddings`
// and `POST /v1/chat/completions`, deterministic, no model behind it. The API
// server under test points AI_BASE_URL at it (see playwright.config.ts).
//
// Embeddings: words of one concept share a dimension, so "bathroom renovation"
// lands near "new tiles for the shower" without sharing a word — enough to
// show a search by meaning. Chat: canned answers chosen by the system prompt;
// a request containing "fail" answers 503, the provider-down path.
import http from 'node:http';

const CONCEPTS = [
  ['bathroom', 'shower', 'tiles', 'tile', 'grout', 'plumber', 'sink', 'toilet', 'bath'],
  ['renovation', 'remodel', 'repair', 'fix', 'renovate', 'redo'],
  ['groceries', 'grocery', 'milk', 'eggs', 'bread', 'cheese', 'supermarket', 'food'],
  ['travel', 'trip', 'flight', 'hotel', 'passport', 'vacation', 'beach'],
];
const HASH_DIMS = 16;

function embed(text) {
  const v = new Array(CONCEPTS.length + HASH_DIMS).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    const concept = CONCEPTS.findIndex((words) => words.includes(word));
    if (concept >= 0) v[concept] += 1;
    else {
      let h = 0;
      for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      v[CONCEPTS.length + (h % HASH_DIMS)] += 0.15;
    }
  }
  return v;
}

function chat(body) {
  const system = body.messages?.[0]?.content ?? '';
  const user = body.messages?.[1]?.content ?? '';
  if (/fail/i.test(user)) return null;
  if (system.includes('checklist')) {
    return JSON.stringify({
      title: 'Beach weekend',
      items: ['Sunscreen', 'Towels', 'Swimsuit'],
    });
  }
  if (system.includes('title')) return 'Bathroom renovation plan';
  return 'New tiles, grout and a plumber visit for the shower.';
}

const port = Number(process.env.OPENKEEP_AI_STUB_PORT ?? 3999);

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (status, payload) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.method === 'GET' && req.url === '/healthz') return send(200, { ok: true });
      if (req.url === '/v1/embeddings') {
        return send(200, {
          data: body.input.map((text, index) => ({ index, embedding: embed(text) })),
        });
      }
      if (req.url === '/v1/chat/completions') {
        const content = chat(body);
        if (content === null) return send(503, { error: { message: 'stub failure' } });
        return send(200, { choices: [{ message: { content } }] });
      }
      send(404, { error: { message: 'not found' } });
    });
  })
  .listen(port, '127.0.0.1', () => console.info(`stub AI provider on :${port}`));
