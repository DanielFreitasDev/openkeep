import { describe, expect, it } from 'vitest';
import type { AiConfig } from '../../config.js';
import { AppError } from '../../lib/errors.js';
import { type AiProvider, AiProviderError } from './provider.js';
import { rankBySimilarity, scoreLabels } from './semantic.js';
import { AiService, PerUserRateLimit } from './service.js';
import { decodeVector, dot, encodeVector, normalize, reciprocalRankFusion } from './vectors.js';

const config: AiConfig = {
  chat: { provider: 'openai', baseUrl: 'http://chat.test:8080/v1', apiKey: undefined, model: 'c' },
  embeddings: {
    baseUrl: 'https://embed.test/v1',
    apiKey: undefined,
    model: 'e',
    queryPrefix: 'q: ',
    documentPrefix: 'd: ',
  },
  timeoutMs: 1_000,
  ratePerMinute: 2,
  semanticMinScore: 0.3,
  labelMinScore: 0.5,
  indexDelaySeconds: 0,
};

/** A provider that records its inputs and answers from the test. */
function fakeProvider(overrides: Partial<AiProvider> = {}) {
  const seen: string[][] = [];
  const provider: AiProvider = {
    chat: async () => 'answer',
    embed: async (inputs) => {
      seen.push(inputs);
      return inputs.map(() => [3, 4]);
    },
    ...overrides,
  };
  return { provider, seen };
}

describe('AiService', () => {
  it('names every host a note may travel to, once each', () => {
    const ai = new AiService(config, fakeProvider().provider);
    expect(ai.status()).toEqual({
      chat: true,
      embeddings: true,
      hosts: ['chat.test:8080', 'embed.test'],
    });
  });

  it('prefixes queries and documents and returns unit vectors', async () => {
    const { provider, seen } = fakeProvider();
    const ai = new AiService(config, provider);
    const q = await ai.embedQuery('u1', 'tiles');
    const [d] = await ai.embedDocuments(['note']);
    expect(seen).toEqual([['q: tiles'], ['d: note']]);
    expect(Array.from(q)).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(dot(q, d as Float32Array)).toBeCloseTo(1);
  });

  it('limits interactive calls per account, not across accounts', async () => {
    const ai = new AiService(config, fakeProvider().provider);
    await ai.chat('u1', { messages: [], maxTokens: 1 });
    await ai.chat('u1', { messages: [], maxTokens: 1 });
    await expect(ai.chat('u1', { messages: [], maxTokens: 1 })).rejects.toMatchObject({
      status: 429,
      code: 'rate_limited',
    });
    await expect(ai.chat('u2', { messages: [], maxTokens: 1 })).resolves.toBe('answer');
  });

  it('turns provider failures into problem details without the provider words', async () => {
    const cases: [AiProviderError['kind'], number, string][] = [
      ['timeout', 504, 'ai_timeout'],
      ['unavailable', 502, 'ai_unavailable'],
      ['misconfigured', 502, 'ai_unavailable'],
      ['bad_response', 502, 'ai_unavailable'],
      ['aborted', 400, 'bad_request'],
    ];
    for (const [kind, status, code] of cases) {
      const ai = new AiService(
        { ...config, ratePerMinute: 100 },
        fakeProvider({
          chat: async () => {
            throw new AiProviderError(kind, 'secret provider detail sk-123');
          },
        }).provider,
      );
      const err = await ai.chat('u', { messages: [], maxTokens: 1 }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(err).toMatchObject({ status, code });
      expect((err as AppError).detail).not.toMatch(/sk-123/);
    }
  });
});

describe('PerUserRateLimit', () => {
  it('frees a slot once a minute has passed since the oldest call', () => {
    let now = 0;
    const limit = new PerUserRateLimit(1, () => now);
    limit.take('u');
    expect(() => limit.take('u')).toThrow(/Try again in 60 s/);
    now = 59_000;
    expect(() => limit.take('u')).toThrow(/Try again in 1 s/);
    now = 60_000;
    expect(() => limit.take('u')).not.toThrow();
  });
});

describe('vectors', () => {
  it('round-trips through bytes', () => {
    const v = normalize([1, 2, 3]);
    expect(Array.from(decodeVector(encodeVector(v)))).toEqual(Array.from(v));
    expect(encodeVector(v)).toHaveLength(12);
  });

  it('keeps a zero vector at zero and refuses to compare different dimensions', () => {
    expect(Array.from(normalize([0, 0]))).toEqual([0, 0]);
    expect(dot(normalize([1, 0]), normalize([1, 0, 0]))).toBe(0);
  });

  it('fuses rankings by reciprocal rank', () => {
    // b is second in both lists and beats a, which only one list knows.
    expect(
      reciprocalRankFusion([
        ['a', 'b'],
        ['c', 'b'],
      ]),
    ).toEqual(['b', 'a', 'c']);
    expect(reciprocalRankFusion([[], ['x']])).toEqual(['x']);
    expect(reciprocalRankFusion([['a'], ['b']])).toEqual(['a', 'b']);
  });
});

describe('ranking by meaning', () => {
  const vec = (...xs: number[]) => encodeVector(normalize(xs));

  it('keeps only candidates above the floor, best first', () => {
    const ranked = rankBySimilarity(
      [
        { noteId: 'far', embedding: vec(0, 1) },
        { noteId: 'near', embedding: vec(1, 0.1) },
        { noteId: 'mid', embedding: vec(1, 1) },
        { noteId: 'empty', embedding: Buffer.alloc(0) },
      ],
      normalize([1, 0]),
      0.5,
      10,
    );
    expect(ranked.map((r) => r.noteId)).toEqual(['near', 'mid']);
  });

  it('scores a label by its closest notes and drops labels under the bar', () => {
    const note = normalize([1, 0]);
    const suggestions = scoreLabels(
      note,
      [
        { labelId: 'home', embedding: vec(1, 0.05) },
        { labelId: 'home', embedding: vec(1, 0.2) },
        { labelId: 'work', embedding: vec(0, 1) },
        { labelId: 'mixed', embedding: vec(1, 1) },
      ],
      0.6,
    );
    expect(suggestions.map((s) => s.labelId)).toEqual(['home', 'mixed']);
    expect(suggestions[0]?.score).toBeGreaterThan(0.95);
  });

  it('suggests at most three labels', () => {
    const rows = ['a', 'b', 'c', 'd'].map((labelId) => ({ labelId, embedding: vec(1, 0) }));
    expect(scoreLabels(normalize([1, 0]), rows, 0.1)).toHaveLength(3);
  });
});
