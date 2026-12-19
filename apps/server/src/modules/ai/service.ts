import type { AiStatus } from '@openkeep/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { AiConfig } from '../../config.js';
import { AppError, errors } from '../../lib/errors.js';
import type { AiProvider, ChatRequest } from './provider.js';
import { AiProviderError, createAiProvider } from './provider.js';
import { normalize } from './vectors.js';

/**
 * A sliding one-minute window per account. In memory on purpose: one server
 * process owns the provider calls, and a restart forgiving a minute of quota
 * costs nothing worth a table.
 */
export class PerUserRateLimit {
  private readonly hits = new Map<string, number[]>();
  constructor(
    private readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Records one call, or throws 429 when the account has used its minute. */
  take(userId: string): void {
    const now = this.now();
    const recent = (this.hits.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= this.perMinute) {
      this.hits.set(userId, recent);
      const wait = Math.ceil((60_000 - (now - (recent[0] as number))) / 1000);
      throw new AppError(
        429,
        'rate_limited',
        'Too Many Requests',
        `Too many AI requests. Try again in ${wait} s.`,
      );
    }
    recent.push(now);
    this.hits.set(userId, recent);
  }
}

/** The provider's failure, as the API's problem details. The provider's own words stay in the log. */
export function aiProblem(err: unknown): unknown {
  if (!(err instanceof AiProviderError)) return err;
  switch (err.kind) {
    case 'timeout':
      return new AppError(
        504,
        'ai_timeout',
        'AI provider timeout',
        'The AI provider took too long to answer.',
      );
    case 'aborted':
      return errors.badRequest('The AI request was cancelled.');
    case 'misconfigured':
      return new AppError(
        502,
        'ai_unavailable',
        'AI provider error',
        'The AI provider refused the request. Check the instance AI configuration.',
      );
    default:
      return new AppError(
        502,
        'ai_unavailable',
        'AI provider error',
        'The AI provider is not answering right now.',
      );
  }
}

/**
 * The one module that talks to the AI provider. Routes and jobs ask it; it
 * owns the deadline and retries (via the provider), the per-account rate
 * limit for interactive calls, and the translation of provider failures into
 * the API's errors. Whether an account may use it at all is asked first, by
 * the routes (`requireAi`), because that answer lives in the database.
 */
export class AiService {
  private readonly limit: PerUserRateLimit;

  constructor(
    readonly config: AiConfig,
    private readonly provider: AiProvider,
    now?: () => number,
  ) {
    this.limit = new PerUserRateLimit(config.ratePerMinute, now);
  }

  static fromConfig(config: AiConfig, log?: FastifyBaseLogger): AiService {
    return new AiService(config, createAiProvider(config, { retries: 2, backoffMs: 500, log }));
  }

  get hasChat(): boolean {
    return this.config.chat !== null;
  }

  get hasEmbeddings(): boolean {
    return this.config.embeddings !== null;
  }

  /** The hosts a note would travel to — what the opt-in has to name. */
  status(): AiStatus {
    const hosts = new Set<string>();
    if (this.config.chat) hosts.add(new URL(this.config.chat.baseUrl).host);
    if (this.config.embeddings) hosts.add(new URL(this.config.embeddings.baseUrl).host);
    return { chat: this.hasChat, embeddings: this.hasEmbeddings, hosts: [...hosts] };
  }

  /** Counts one interactive request against the account's minute (429 past it). */
  throttle(userId: string): void {
    this.limit.take(userId);
  }

  /** An interactive chat call on behalf of one account (rate-limited). */
  async chat(userId: string, req: ChatRequest, signal?: AbortSignal): Promise<string> {
    this.limit.take(userId);
    try {
      return await this.provider.chat(req, signal);
    } catch (err) {
      throw aiProblem(err);
    }
  }

  /** The vector of a search query, for one account (rate-limited). */
  async embedQuery(userId: string, text: string, signal?: AbortSignal): Promise<Float32Array> {
    this.limit.take(userId);
    const prefix = this.config.embeddings?.queryPrefix ?? '';
    try {
      const [vector] = await this.provider.embed([`${prefix}${text}`], signal);
      return normalize(vector ?? []);
    } catch (err) {
      throw aiProblem(err);
    }
  }

  /**
   * Note vectors, for the indexer. Not rate-limited per account: it runs in
   * the background, one note per job, and its pace is the queue's. Throws the
   * raw provider error so pg-boss can retry it.
   */
  async embedDocuments(texts: string[], signal?: AbortSignal): Promise<Float32Array[]> {
    const prefix = this.config.embeddings?.documentPrefix ?? '';
    const vectors = await this.provider.embed(
      texts.map((t) => `${prefix}${t}`),
      signal,
    );
    return vectors.map((v) => normalize(v));
  }
}
