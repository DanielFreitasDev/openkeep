import { describe, expect, it, vi } from 'vitest';
import type { AiConfig } from '../../config.js';
import { AiProviderError, createAiProvider, postJson, stripThinking } from './provider.js';

const base: AiConfig = {
  chat: { provider: 'openai', baseUrl: 'http://ai.test/v1', apiKey: 'sk-test', model: 'chat-1' },
  embeddings: {
    baseUrl: 'http://ai.test/v1',
    apiKey: 'sk-test',
    model: 'embed-1',
    queryPrefix: '',
    documentPrefix: '',
  },
  timeoutMs: 1_000,
  ratePerMinute: 10,
  semanticMinScore: 0.3,
  labelMinScore: 0.45,
  indexDelaySeconds: 0,
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** A fetch that answers from a queue, recording what it was asked. */
function scripted(...answers: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

const opts = (f: typeof fetch) => ({ retries: 2, backoffMs: 1, fetch: f });

async function failure(p: Promise<unknown>): Promise<AiProviderError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof AiProviderError) return err;
    throw err;
  }
  throw new Error('expected a failure');
}

describe('OpenAI-compatible chat', () => {
  it('posts the model, messages and token ceiling with a bearer key, and returns the text', async () => {
    const s = scripted(json({ choices: [{ message: { content: '  A title  ' } }] }));
    const provider = createAiProvider(base, opts(s.fetch));
    const text = await provider.chat({
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 64,
    });
    expect(text).toBe('A title');
    expect(s.calls[0]?.url).toBe('http://ai.test/v1/chat/completions');
    const headers = s.calls[0]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer sk-test');
    expect(JSON.parse(String(s.calls[0]?.init.body))).toEqual({
      model: 'chat-1',
      messages: [{ role: 'user', content: 'hi' }],
      max_completion_tokens: 64,
      stream: false,
    });
  });

  it('sends no authorization header when no key is configured (Ollama)', async () => {
    const s = scripted(json({ choices: [{ message: { content: 'ok' } }] }));
    const noKey: AiConfig = {
      ...base,
      chat: { ...(base.chat as NonNullable<AiConfig['chat']>), apiKey: undefined },
    };
    await createAiProvider(noKey, opts(s.fetch)).chat({ messages: [], maxTokens: 1 });
    expect(
      (s.calls[0]?.init.headers as Record<string, string> | undefined)?.authorization,
    ).toBeUndefined();
  });

  it('drops an inline reasoning block', async () => {
    const s = scripted(json({ choices: [{ message: { content: '<think>hmm</think>\nTitle' } }] }));
    expect(await createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 })).toBe(
      'Title',
    );
  });

  it('treats an empty answer as a bad response', async () => {
    const s = scripted(json({ choices: [{ message: { content: '' } }] }));
    const err = await failure(
      createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 }),
    );
    expect(err.kind).toBe('bad_response');
  });

  it('retries a 503 and a network error, then succeeds', async () => {
    const s = scripted(
      json({ error: 'busy' }, 503),
      new TypeError('fetch failed'),
      json({ choices: [{ message: { content: 'done' } }] }),
    );
    expect(await createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 })).toBe(
      'done',
    );
    expect(s.calls).toHaveLength(3);
  });

  it('gives up after the retries as unavailable', async () => {
    const s = scripted(json({}, 500), json({}, 502), json({}, 503));
    const err = await failure(
      createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 }),
    );
    expect(err.kind).toBe('unavailable');
    expect(err.status).toBe(503);
    expect(s.calls).toHaveLength(3);
  });

  it('never retries a refusal (wrong key, unknown model)', async () => {
    const s = scripted(json({ error: 'model not found' }, 404));
    const err = await failure(
      createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 }),
    );
    expect(err.kind).toBe('misconfigured');
    expect(s.calls).toHaveLength(1);
  });

  it('rejects a body that is not the chat shape', async () => {
    const s = scripted(json({ nope: true }));
    const err = await failure(
      createAiProvider(base, opts(s.fetch)).chat({ messages: [], maxTokens: 1 }),
    );
    expect(err.kind).toBe('bad_response');
  });
});

describe('Anthropic chat', () => {
  const anthropic: AiConfig = {
    ...base,
    chat: {
      provider: 'anthropic',
      baseUrl: 'https://anthropic.test',
      apiKey: 'ak-test',
      model: 'claude-test',
    },
  };

  it('moves the system prompt out of the messages and reads the text blocks', async () => {
    const s = scripted(json({ content: [{ type: 'text', text: 'Hello' }] }));
    const text = await createAiProvider(anthropic, opts(s.fetch)).chat({
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'hi' },
      ],
      maxTokens: 32,
    });
    expect(text).toBe('Hello');
    expect(s.calls[0]?.url).toBe('https://anthropic.test/v1/messages');
    const headers = s.calls[0]?.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('ak-test');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(JSON.parse(String(s.calls[0]?.init.body))).toEqual({
      model: 'claude-test',
      max_tokens: 32,
      system: 'be brief',
      messages: [{ role: 'user', content: 'hi' }],
    });
  });
});

describe('embeddings', () => {
  it('returns one vector per input, in the order of `index`', async () => {
    const s = scripted(
      json({
        data: [
          { index: 1, embedding: [0, 1] },
          { index: 0, embedding: [1, 0] },
        ],
      }),
    );
    const vectors = await createAiProvider(base, opts(s.fetch)).embed(['a', 'b']);
    expect(vectors).toEqual([
      [1, 0],
      [0, 1],
    ]);
    expect(JSON.parse(String(s.calls[0]?.init.body))).toEqual({
      model: 'embed-1',
      input: ['a', 'b'],
    });
  });

  it('rejects a count or a dimension that does not match', async () => {
    const s = scripted(
      json({ data: [{ embedding: [1, 0] }] }),
      json({ data: [{ embedding: [1, 0] }, { embedding: [1] }] }),
    );
    const provider = createAiProvider(base, opts(s.fetch));
    expect((await failure(provider.embed(['a', 'b']))).kind).toBe('bad_response');
    expect((await failure(provider.embed(['a', 'b']))).kind).toBe('bad_response');
  });

  it('reports a model that is not configured without calling anything', async () => {
    const s = scripted();
    const provider = createAiProvider({ ...base, embeddings: null }, opts(s.fetch));
    expect((await failure(provider.embed(['a']))).kind).toBe('misconfigured');
    expect(s.calls).toHaveLength(0);
  });
});

describe('deadline and cancellation', () => {
  /** A fetch that never answers until its signal fires. */
  const hanging = (async (_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;

  it('times out as `timeout`', async () => {
    const err = await failure(
      postJson(
        'http://ai.test/x',
        {},
        {},
        { timeoutMs: 30, retries: 2, backoffMs: 1, fetch: hanging },
      ),
    );
    expect(err.kind).toBe('timeout');
  });

  it('reports a caller abort as `aborted`, not a timeout', async () => {
    const controller = new AbortController();
    const pending = postJson(
      'http://ai.test/x',
      {},
      {},
      { timeoutMs: 5_000, retries: 0, backoffMs: 1, fetch: hanging },
      controller.signal,
    );
    controller.abort();
    expect((await failure(pending)).kind).toBe('aborted');
  });

  it('does not wait out a Retry-After longer than the deadline', async () => {
    const s = scripted(json({}, 429, { 'retry-after': '120' }));
    const started = Date.now();
    const err = await failure(
      postJson(
        'http://ai.test/x',
        {},
        {},
        { timeoutMs: 500, retries: 3, backoffMs: 1, fetch: s.fetch },
      ),
    );
    expect(err.kind).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(400);
  });
});

describe('stripThinking', () => {
  it('removes closed and leading reasoning blocks', () => {
    expect(stripThinking('<think>a\nb</think> Answer')).toBe('Answer');
    expect(stripThinking('reasoning without opener</think>Answer')).toBe('Answer');
    expect(stripThinking('Plain')).toBe('Plain');
  });
});
