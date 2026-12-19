import { readFileSync } from 'node:fs';
import type { Attachment, FullNote, Label, LabelSuggestion } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { noteEmbeddings } from '../../src/db/schema/ai.js';
import { type AiIndexJob, indexNote, sweepIndex } from '../../src/modules/ai/indexing.js';
import { AiService } from '../../src/modules/ai/service.js';
import type { MediaEngines } from '../../src/modules/media-text/engines.js';
import { mediaTextJob } from '../../src/modules/media-text/service.js';
import { Realtime } from '../../src/realtime/registry.js';
import { type FakeAi, startFakeAi } from '../fake-ai-server.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * The AI features against a fake OpenAI-compatible server: the wire contract,
 * the provider failing in each way it can, and the privacy promises — nothing
 * leaves before the opt-in, a protected note never leaves, and nobody finds or
 * borrows what belongs to another account.
 */

type Inject = (
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  url: string,
  cookie: string,
  payload?: unknown,
) => Promise<{ statusCode: number; json: () => unknown; body: string }>;

function injector(t: TestApp): Inject {
  return (method, url, cookie, payload) =>
    t.app.inject({
      method,
      url,
      headers: { cookie },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
}

describe('AI not configured', () => {
  let t: TestApp;
  let req: Inject;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    req = injector(t);
    cookie = await t.signUp('noai@example.com');
  });
  afterAll(async () => {
    await t.close();
  });

  it('reports no capability and refuses every AI route with ai_not_configured', async () => {
    expect((await req('GET', '/api/ai/status', cookie)).json()).toEqual({
      chat: false,
      embeddings: false,
      hosts: [],
    });
    const list = await req('POST', '/api/ai/list', cookie, { prompt: 'camping' });
    expect(list.statusCode).toBe(404);
    expect(list.json()).toMatchObject({ code: 'ai_not_configured' });
    const search = await req('GET', '/api/search?q=tiles&semantic=true', cookie);
    expect(search.statusCode).toBe(404);
  });

  it('will not record an opt-in there is no provider for', async () => {
    const res = await req('PATCH', '/api/settings', cookie, { aiEnabled: true });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'ai_not_configured' });
    expect((await req('GET', '/api/settings', cookie)).json()).toMatchObject({ aiEnabled: false });
  });

  it('keeps word search exactly as it was', async () => {
    await req('POST', '/api/notes', cookie, { title: 'Shower tiles' });
    const res = await req('GET', '/api/search?q=tiles', cookie);
    expect((res.json() as FullNote[]).map((n) => n.title)).toEqual(['Shower tiles']);
  });
});

describe('AI with an OpenAI-compatible provider', () => {
  let t: TestApp;
  let req: Inject;
  let fake: FakeAi;
  let ai: AiService;
  let alice: string;
  let bob: string;
  /** Index jobs the routes enqueued, run when the test says so. */
  const queued: AiIndexJob[] = [];

  const drain = async () => {
    while (queued.length > 0) {
      const job = queued.shift() as AiIndexJob;
      if (job.kind === 'note') await indexNote(t.db, ai, job.noteId);
      else await sweepIndex(t.db, ai, { limit: 500 });
    }
  };

  const note = async (cookie: string, body: Record<string, unknown>) => {
    const res = await req('POST', '/api/notes', cookie, body);
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };
  const optIn = async (cookie: string, on = true) => {
    const res = await req('PATCH', '/api/settings', cookie, { aiEnabled: on });
    expect(res.statusCode).toBe(200);
    await drain();
  };
  const search = async (cookie: string, q: string, semantic = true) => {
    const res = await req(
      'GET',
      `/api/search?q=${encodeURIComponent(q)}${semantic ? '&semantic=true' : ''}`,
      cookie,
    );
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as FullNote[]).map((n) => n.title);
  };
  const label = async (cookie: string, name: string) =>
    (await req('POST', '/api/labels', cookie, { name })).json() as Label;
  const tag = async (cookie: string, noteId: string, labelId: string) =>
    expect((await req('PUT', `/api/notes/${noteId}/labels/${labelId}`, cookie)).statusCode).toBe(
      204,
    );
  const embeddingOf = async (noteId: string) =>
    (await t.db.select().from(noteEmbeddings).where(eq(noteEmbeddings.noteId, noteId)))[0];

  beforeAll(async () => {
    fake = await startFakeAi();
    t = await createTestApp(
      {
        AI_BASE_URL: fake.baseUrl,
        AI_API_KEY: 'sk-fake',
        AI_CHAT_MODEL: 'fake-chat',
        AI_EMBEDDING_MODEL: 'fake-embed',
        AI_EMBEDDING_DOCUMENT_PREFIX: 'doc: ',
        AI_EMBEDDING_QUERY_PREFIX: 'query: ',
        AI_SEMANTIC_MIN_SCORE: '0.5',
        AI_LABEL_MIN_SCORE: '0.6',
        AI_TIMEOUT_SECONDS: '2',
        AI_RATE_LIMIT_PER_MINUTE: '1000',
      },
      ({ config }) => {
        if (!config.ai) throw new Error('AI config expected');
        ai = AiService.fromConfig(config.ai);
        return {
          ai,
          enqueueAiIndex: async (job) => {
            queued.push(job);
          },
        };
      },
    );
    req = injector(t);
    alice = await t.signUp('alice-ai@example.com', 'Alice');
    bob = await t.signUp('bob-ai@example.com', 'Bob');
  });
  afterAll(async () => {
    await t.close();
    await fake.close();
  });
  beforeEach(() => {
    fake.reset();
  });

  it('names the provider host for the opt-in', async () => {
    const host = new URL(fake.baseUrl).host;
    expect((await req('GET', '/api/ai/status', alice)).json()).toEqual({
      chat: true,
      embeddings: true,
      hosts: [host],
    });
  });

  it('sends nothing for an account that has not opted in', async () => {
    const n = await note(alice, { title: 'Private', bodyHtml: '<p>Call the plumber</p>' });
    await drain();
    expect(await embeddingOf(n.id)).toBeUndefined();
    for (const [method, url, payload] of [
      ['POST', '/api/ai/list', { prompt: 'camping' }],
      ['POST', `/api/notes/${n.id}/ai`, { action: 'title' }],
      ['GET', `/api/notes/${n.id}/label-suggestions`, undefined],
      ['GET', '/api/search?q=bathroom&semantic=true', undefined],
    ] as const) {
      const res = await req(method, url, alice, payload);
      expect(res.statusCode, url).toBe(403);
      expect(res.json()).toMatchObject({ code: 'ai_not_enabled' });
    }
    expect(fake.requests).toHaveLength(0);
  });

  it('indexes on opt-in and finds notes by meaning, fused with word matches', async () => {
    const shower = await note(alice, {
      title: 'Shower',
      bodyHtml: '<p>Buy grout and new tiles, call the plumber</p>',
    });
    await note(alice, {
      title: 'Groceries',
      type: 'list',
      items: [{ text: 'milk' }, { text: 'eggs' }],
    });
    await note(alice, { title: 'Renovation budget', bodyHtml: '<p>Ask the bank</p>' });
    await optIn(alice);

    const embedded = fake.requests.filter((r) => r.path === '/v1/embeddings');
    expect(embedded.length).toBeGreaterThan(0);
    expect(embedded[0]?.headers.authorization).toBe('Bearer sk-fake');
    expect(embedded[0]?.body.model).toBe('fake-embed');
    expect((embedded[0]?.body.input as string[] | undefined)?.[0]).toMatch(/^doc: /);
    // Once indexed, nothing is stale: a second sweep finds no work (the
    // microsecond stamp once made every note stale forever).
    expect(await sweepIndex(t.db, ai, { limit: 500 })).toEqual({
      indexed: 0,
      removed: 0,
      unchanged: 0,
    });
    const stored = await embeddingOf(shower.id);
    expect(stored?.model).toBe('fake-embed');
    expect(stored?.dims).toBe(20);

    // No word of "bathroom remodel" is in the shower note; the meaning is.
    expect(await search(alice, 'bathroom remodel', false)).toEqual([]);
    const hybrid = await search(alice, 'bathroom remodel');
    expect(hybrid).toContain('Shower');
    expect(hybrid).toContain('Renovation budget');
    expect(hybrid).not.toContain('Groceries');
    // A word match that is also a meaning match ranks first.
    expect(await search(alice, 'renovation')).toEqual(['Renovation budget']);
    const query = fake.requests.find((r) => (r.body.input as string[])?.[0]?.startsWith('query: '));
    expect(query).toBeDefined();
  });

  it('re-embeds an edited note once its words change, and not otherwise', async () => {
    const n = await note(alice, { title: 'Weekend', bodyHtml: '<p>Beach and hotel</p>' });
    await drain();
    const before = await embeddingOf(n.id);
    fake.reset();
    await req('PATCH', `/api/notes/${n.id}/state`, alice, { pinned: true });
    await drain();
    expect(fake.requests).toHaveLength(0);
    await req('PATCH', `/api/notes/${n.id}`, alice, { bodyHtml: '<p>Milk and bread</p>' });
    await drain();
    const after = await embeddingOf(n.id);
    expect(fake.requests).toHaveLength(1);
    expect(after?.contentHash).not.toBe(before?.contentHash);
    expect(await search(alice, 'supermarket')).toContain('Weekend');
  });

  it('never shows one account the notes of another, and finds shared notes for each member', async () => {
    await note(bob, { title: 'Bob bathroom', bodyHtml: '<p>shower and grout</p>' });
    await optIn(bob);
    expect(await search(alice, 'bathroom')).not.toContain('Bob bathroom');
    expect(await search(bob, 'bathroom')).toEqual(['Bob bathroom']);

    const shared = await note(alice, { title: 'Our trip', bodyHtml: '<p>passport flight</p>' });
    const invite = await req('POST', `/api/notes/${shared.id}/collaborators`, alice, {
      email: 'bob-ai@example.com',
    });
    expect(invite.statusCode).toBe(201);
    await drain();
    expect(await search(alice, 'vacation')).toContain('Our trip');
    expect(await search(bob, 'vacation')).toContain('Our trip');
  });

  it('never sends a protected note, and drops its vector', async () => {
    const secret = await note(alice, {
      title: 'Diary',
      bodyHtml: '<p>shower thoughts zebra-secret</p>',
    });
    await drain();
    expect(await embeddingOf(secret.id)).toBeDefined();
    expect((await req('POST', `/api/notes/${secret.id}/lock`, alice)).statusCode).toBe(200);
    await drain();
    expect(await embeddingOf(secret.id)).toBeUndefined();

    fake.reset();
    await sweepIndex(t.db, ai, { limit: 500 });
    const action = await req('POST', `/api/notes/${secret.id}/ai`, alice, { action: 'summarize' });
    expect([403, 423]).toContain(action.statusCode);
    const suggest = await req('GET', `/api/notes/${secret.id}/label-suggestions`, alice);
    expect([403, 423]).toContain(suggest.statusCode);
    expect(await search(alice, 'bathroom')).not.toContain('Diary');
    expect(fake.sentText()).not.toMatch(/zebra-secret/);
  });

  it("suggests the requester's own labels from similar notes, above the bar only", async () => {
    const home = await label(alice, 'Home');
    const food = await label(alice, 'Food');
    const a = await note(alice, { title: 'Sink', bodyHtml: '<p>plumber toilet</p>' });
    const b = await note(alice, { title: 'Tiles', bodyHtml: '<p>grout bath</p>' });
    const c = await note(alice, { title: 'Market', bodyHtml: '<p>cheese bread</p>' });
    await tag(alice, a.id, home.id);
    await tag(alice, b.id, home.id);
    await tag(alice, c.id, food.id);

    // Bob files a shared bathroom note under a label of his own.
    const bobs = await label(bob, 'Bob renovations');
    const sharedNote = await note(alice, { title: 'Shared shower', bodyHtml: '<p>shower</p>' });
    await req('POST', `/api/notes/${sharedNote.id}/collaborators`, alice, {
      email: 'bob-ai@example.com',
    });
    await tag(bob, sharedNote.id, bobs.id);
    await drain();

    const fresh = await note(alice, { title: 'Leak', bodyHtml: '<p>the shower and the sink</p>' });
    const res = await req('GET', `/api/notes/${fresh.id}/label-suggestions`, alice);
    expect(res.statusCode).toBe(200);
    const suggestions = res.json() as LabelSuggestion[];
    expect(suggestions.map((s) => s.labelId)).toEqual([home.id]);
    expect(suggestions.map((s) => s.labelId)).not.toContain(bobs.id);

    const unrelated = await note(alice, { title: 'Quantum', bodyHtml: '<p>lecture notes</p>' });
    expect(
      (await req('GET', `/api/notes/${unrelated.id}/label-suggestions`, alice)).json(),
    ).toEqual([]);
    // A note that already has a label gets no suggestion.
    expect((await req('GET', `/api/notes/${a.id}/label-suggestions`, alice)).json()).toEqual([]);
  });

  it('proposes a title and a summary without writing anything', async () => {
    const n = await note(alice, {
      title: '',
      bodyHtml: '<p>We need to repaint the kitchen and fix the window before May.</p>',
    });
    fake.chatReply((body) => {
      const system = (body.messages as { content: string }[])[0]?.content ?? '';
      return system.includes('title') ? '"Kitchen repairs."' : 'Repaint the kitchen.';
    });
    const title = await req('POST', `/api/notes/${n.id}/ai`, alice, { action: 'title' });
    expect(title.statusCode).toBe(200);
    expect(title.json()).toEqual({ text: 'Kitchen repairs' });
    const chat = fake.requests.find((r) => r.path === '/v1/chat/completions');
    expect(chat?.body.model).toBe('fake-chat');
    const messages = chat?.body.messages as { role: string; content: string }[];
    expect(messages[1]?.content).toContain('<note>\nWe need to repaint the kitchen');

    const summary = await req('POST', `/api/notes/${n.id}/ai`, alice, { action: 'summarize' });
    expect(summary.json()).toEqual({ text: 'Repaint the kitchen.' });
    const after = (await req('GET', `/api/notes/${n.id}`, alice)).json() as FullNote;
    expect(after.title).toBe('');
  });

  it('refuses a viewer the note actions', async () => {
    const n = await note(alice, { title: 'Read only', bodyHtml: '<p>text</p>' });
    await req('POST', `/api/notes/${n.id}/collaborators`, alice, {
      email: 'bob-ai@example.com',
      role: 'viewer',
    });
    const res = await req('POST', `/api/notes/${n.id}/ai`, bob, { action: 'title' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'note_read_only' });
  });

  it('drafts a list from a request', async () => {
    fake.chatReply(() => '```json\n{"title":"Camping","items":["Tent","Stove","Lamp"]}\n```');
    const res = await req('POST', '/api/ai/list', alice, { prompt: 'a camping weekend' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ title: 'Camping', items: ['Tent', 'Stove', 'Lamp'] });
    const sent = fake.requests[0]?.body.messages as { content: string }[];
    expect(sent[1]?.content).toBe('<request>\na camping weekend\n</request>');

    const empty = await req('POST', '/api/ai/list', alice, { prompt: '   ' });
    expect(empty.statusCode).toBe(400);
  });

  it('retries a failing provider, then answers 502 ai_unavailable', async () => {
    fake.failWith(503);
    const res = await req('POST', '/api/ai/list', alice, { prompt: 'party' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ code: 'ai_unavailable' });
    expect(fake.requests).toHaveLength(3);
  });

  it('recovers when a single failure is followed by success', async () => {
    fake.failWith(500, 1);
    fake.chatReply(() => '- Cups\n- Plates');
    const res = await req('POST', '/api/ai/list', alice, { prompt: 'party' });
    expect(res.statusCode).toBe(200);
    expect(fake.requests).toHaveLength(2);
  });

  it('does not retry a refused key and says the configuration is wrong', async () => {
    fake.failWith(401);
    const res = await req('POST', '/api/ai/list', alice, { prompt: 'party' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ code: 'ai_unavailable' });
    expect(fake.requests).toHaveLength(1);
  });

  it('times out a provider that never answers with 504 ai_timeout', async () => {
    fake.hang(true);
    const res = await req('POST', '/api/ai/list', alice, { prompt: 'party' });
    expect(res.statusCode).toBe(504);
    expect(res.json()).toMatchObject({ code: 'ai_timeout' });
    fake.hang(false);
  });

  it('reports a provider failure during a search by meaning; word search is unaffected', async () => {
    fake.failWith(500);
    const res = await req('GET', '/api/search?q=bathroom&semantic=true', alice);
    expect(res.statusCode).toBe(502);
    // Word search does not touch the provider at all.
    expect((await req('GET', '/api/search?q=shower', alice)).statusCode).toBe(200);
  });

  it('forgets the vectors of an account that opts out, and a deleted note takes its own', async () => {
    const n = await note(alice, { title: 'Temporary', bodyHtml: '<p>hotel</p>' });
    await drain();
    expect(await embeddingOf(n.id)).toBeDefined();
    await req('POST', `/api/notes/${n.id}/trash`, alice);
    await req('DELETE', `/api/notes/${n.id}`, alice);
    expect(await embeddingOf(n.id)).toBeUndefined();

    const kept = await note(alice, { title: 'Kept', bodyHtml: '<p>flight</p>' });
    await drain();
    expect(await embeddingOf(kept.id)).toBeDefined();
    await optIn(alice, false);
    expect(await embeddingOf(kept.id)).toBeUndefined();
    expect((await req('GET', '/api/search?q=flight&semantic=true', alice)).statusCode).toBe(403);
    await optIn(alice, true);
    expect(await embeddingOf(kept.id)).toBeDefined();
  });
});

/**
 * The words read out of pictures and recordings (modules/media-text) are part
 * of what a note says: they go into its embedding, and a note whose attachment
 * text changes is re-embedded through the same realtime stream as an edit.
 */
describe('AI with attachment text', () => {
  let t: TestApp;
  let req: Inject;
  let fake: FakeAi;
  let ai: AiService;
  let owner: string;
  const queued: AiIndexJob[] = [];
  const mediaQueue: string[] = [];
  const realtime = new Realtime();
  let ocrText = '';
  const engines: MediaEngines = {
    ocr: { languages: ['eng'], recognize: async () => ocrText },
    transcriber: null,
  };

  const drainMedia = async () => {
    for (const id of mediaQueue.splice(0)) {
      await mediaTextJob(t.db, t.storage, engines, id, realtime);
    }
  };
  const drainIndex = async () => {
    for (const job of queued.splice(0)) {
      if (job.kind === 'note') await indexNote(t.db, ai, job.noteId);
      else await sweepIndex(t.db, ai, { limit: 500 });
    }
  };
  const embeddedInputs = () =>
    fake.requests
      .filter((r) => r.path === '/v1/embeddings')
      .flatMap((r) => r.body.input as string[]);

  beforeAll(async () => {
    fake = await startFakeAi();
    t = await createTestApp(
      {
        AI_BASE_URL: fake.baseUrl,
        AI_EMBEDDING_MODEL: 'fake-embed',
        AI_SEMANTIC_MIN_SCORE: '0.5',
        AI_TIMEOUT_SECONDS: '2',
        AI_RATE_LIMIT_PER_MINUTE: '1000',
      },
      ({ config }) => {
        if (!config.ai) throw new Error('AI config expected');
        ai = AiService.fromConfig(config.ai);
        return {
          ai,
          realtime,
          enqueueAiIndex: async (job) => {
            queued.push(job);
          },
          mediaText: {
            engines,
            enqueue: async (id) => {
              mediaQueue.push(id);
            },
          },
        };
      },
    );
    req = injector(t);
    owner = await t.signUp('ai-media@example.com', 'Owner');
    expect((await req('PATCH', '/api/settings', owner, { aiEnabled: true })).statusCode).toBe(200);
    await drainIndex();
  });
  afterAll(async () => {
    await t.close();
    await fake.close();
  });

  it('embeds the text read from a picture, and re-embeds when the picture goes', async () => {
    const created = await req('POST', '/api/notes', owner, { title: 'Scan' });
    expect(created.statusCode).toBe(201);
    const noteId = (created.json() as FullNote).id;
    await drainIndex();
    expect(await search(t, owner, 'bathroom')).not.toContain('Scan');

    ocrText = 'Shower grout and tiles';
    const { payload, headers } = multipart(
      readFileSync(new URL('../fixtures/media/ocr-search.png', import.meta.url)),
      'scan.png',
      'image/png',
    );
    const upload = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/attachments`,
      headers: { ...headers, cookie: owner },
      payload,
    });
    expect(upload.statusCode).toBe(201);
    const attachmentId = (upload.json() as Attachment).id;
    // The read finishes after the upload; its announcement is what re-indexes.
    await drainMedia();
    fake.reset();
    await drainIndex();
    expect(embeddedInputs()).toEqual([expect.stringContaining('Shower grout and tiles')]);
    // "bathroom" is in neither the title nor the picture's words; the meaning is.
    expect(await search(t, owner, 'bathroom')).toContain('Scan');

    fake.reset();
    expect((await req('DELETE', `/api/attachments/${attachmentId}`, owner)).statusCode).toBe(204);
    await drainIndex();
    expect(embeddedInputs()).toHaveLength(1);
    expect(embeddedInputs()[0]).not.toContain('grout');
    expect(await search(t, owner, 'bathroom')).not.toContain('Scan');
  });
});

async function search(t: TestApp, cookie: string, q: string): Promise<string[]> {
  const res = await injector(t)(
    'GET',
    `/api/search?q=${encodeURIComponent(q)}&semantic=true`,
    cookie,
  );
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as FullNote[]).map((n) => n.title);
}

function multipart(fileBuf: Buffer, filename: string, contentType: string) {
  const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, fileBuf, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('AI rate limit', () => {
  let t: TestApp;
  let fake: FakeAi;

  beforeAll(async () => {
    fake = await startFakeAi();
    t = await createTestApp({
      AI_BASE_URL: fake.baseUrl,
      AI_CHAT_MODEL: 'fake-chat',
      AI_RATE_LIMIT_PER_MINUTE: '2',
    });
  });
  afterAll(async () => {
    await t.close();
    await fake.close();
  });

  it('answers 429 past the per-account minute, before calling the provider', async () => {
    const cookie = await t.signUp('busy@example.com');
    const req = injector(t);
    await req('PATCH', '/api/settings', cookie, { aiEnabled: true });
    fake.chatReply(() => '- a\n- b');
    expect((await req('POST', '/api/ai/list', cookie, { prompt: 'x' })).statusCode).toBe(200);
    expect((await req('POST', '/api/ai/list', cookie, { prompt: 'x' })).statusCode).toBe(200);
    const third = await req('POST', '/api/ai/list', cookie, { prompt: 'x' });
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ code: 'rate_limited' });
    expect(fake.requests).toHaveLength(2);
    // Embeddings are not configured here: the meaning features say so.
    expect((await req('GET', '/api/search?q=a&semantic=true', cookie)).json()).toMatchObject({
      code: 'ai_not_configured',
    });
  });
});
