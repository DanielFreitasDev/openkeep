import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import type { AiConfig, AiEndpoint } from '../../config.js';

/**
 * Why a provider call failed, in the terms a caller can act on:
 * - `timeout`: the deadline passed (the provider is slow or wedged).
 * - `unavailable`: unreachable, overloaded or erroring (5xx, 429, refused).
 * - `misconfigured`: the provider refused the request itself — a wrong key,
 *   an unknown model, a bad base URL. Retrying cannot help; the deploy can.
 * - `bad_response`: it answered, but not with what the API promises.
 * - `aborted`: the caller cancelled (the person closed the dialog).
 */
export type AiFailure = 'timeout' | 'unavailable' | 'misconfigured' | 'bad_response' | 'aborted';

export class AiProviderError extends Error {
  readonly kind: AiFailure;
  /** The provider's HTTP status, when it answered at all. */
  readonly status: number | undefined;
  constructor(kind: AiFailure, message: string, status?: number) {
    super(message);
    this.name = 'AiProviderError';
    this.kind = kind;
    this.status = status;
  }
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  /** A ceiling, generous on purpose: reasoning models spend it before they answer. */
  maxTokens: number;
}

/** Every network call an AI feature makes goes through one of these two. */
export interface AiProvider {
  chat(req: ChatRequest, signal?: AbortSignal): Promise<string>;
  /** One vector per input, in input order. */
  embed(inputs: string[], signal?: AbortSignal): Promise<number[][]>;
}

export interface HttpOptions {
  timeoutMs: number;
  /** Extra attempts after the first, for failures a retry can fix. */
  retries: number;
  /** First backoff step; doubles per attempt, with jitter. Tests shrink it. */
  backoffMs: number;
  log?: FastifyBaseLogger;
  fetch?: typeof fetch;
}

const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/** `Retry-After` in seconds or as an HTTP date, in ms; undefined when absent or unreadable. */
function retryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

/** The provider's own error message, trimmed, for the log — never for the end user. */
async function errorText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return '';
  }
}

/**
 * POST JSON with one deadline across every attempt, retrying what a retry can
 * fix (network errors, 429, 5xx) with exponential backoff and full jitter, and
 * honouring `Retry-After` while it fits the deadline. Logs the call's shape —
 * host, path, status, duration, attempt — and never its content.
 */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: HttpOptions,
  signal?: AbortSignal,
): Promise<unknown> {
  const doFetch = opts.fetch ?? fetch;
  const deadline = AbortSignal.timeout(opts.timeoutMs);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const started = Date.now();
  const target = new URL(url);
  const where = { host: target.host, path: target.pathname };

  const failed = (err: AiProviderError): never => {
    opts.log?.warn(
      { ...where, kind: err.kind, status: err.status, ms: Date.now() - started },
      err.message,
    );
    throw err;
  };
  const abortReason = (): AiProviderError =>
    signal?.aborted
      ? new AiProviderError('aborted', 'AI request cancelled')
      : new AiProviderError('timeout', `AI provider did not answer within ${opts.timeoutMs} ms`);

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: combined,
      });
    } catch (err) {
      if (combined.aborted) return failed(abortReason());
      if (attempt >= opts.retries) {
        return failed(
          new AiProviderError('unavailable', `AI provider unreachable: ${(err as Error).message}`),
        );
      }
      await backoff(attempt, undefined);
      continue;
    }

    if (res.ok) {
      try {
        const json = await res.json();
        opts.log?.info(
          { ...where, status: res.status, ms: Date.now() - started, attempt },
          'ai call',
        );
        return json;
      } catch {
        if (combined.aborted) return failed(abortReason());
        return failed(
          new AiProviderError('bad_response', 'AI provider sent invalid JSON', res.status),
        );
      }
    }

    const detail = await errorText(res);
    if (!RETRYABLE.has(res.status)) {
      return failed(
        new AiProviderError(
          'misconfigured',
          `AI provider refused the request (${res.status}): ${detail}`,
          res.status,
        ),
      );
    }
    if (attempt >= opts.retries) {
      return failed(
        new AiProviderError(
          'unavailable',
          `AI provider failed (${res.status}): ${detail}`,
          res.status,
        ),
      );
    }
    await backoff(attempt, retryAfterMs(res.headers.get('retry-after')));
  }

  async function backoff(attempt: number, hinted: number | undefined): Promise<void> {
    const jittered = Math.random() * opts.backoffMs * 2 ** attempt;
    const wait = hinted ?? jittered;
    const remaining = opts.timeoutMs - (Date.now() - started);
    // A hint longer than what is left of the deadline is a timeout already.
    if (wait >= remaining) failed(abortReason());
    try {
      await sleep(wait, combined);
    } catch {
      failed(abortReason());
    }
  }
}

const zChatCompletion = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable().optional() }) }))
    .min(1),
});

const zEmbeddings = z.object({
  data: z.array(z.object({ index: z.number().int().optional(), embedding: z.array(z.number()) })),
});

const zAnthropicMessage = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

function parsed<T>(schema: z.ZodType<T>, json: unknown, what: string): T {
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new AiProviderError('bad_response', `AI provider sent an unexpected ${what} response`);
  }
  return result.data;
}

/** A reasoning model's scratchpad, when the server leaves it inline. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*<\/think>/i, '')
    .trim();
}

function bearer(endpoint: AiEndpoint): Record<string, string> {
  return endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {};
}

/** Chat over `POST {base}/chat/completions`, the OpenAI shape every compatible server speaks. */
function openAiChat(endpoint: AiEndpoint, opts: HttpOptions): AiProvider['chat'] {
  return async (req, signal) => {
    const json = await postJson(
      `${endpoint.baseUrl}/chat/completions`,
      bearer(endpoint),
      {
        model: endpoint.model,
        messages: req.messages,
        // The current name of the ceiling (OpenAI rejects `max_tokens` on its
        // newer models); servers that do not know it ignore it.
        max_completion_tokens: req.maxTokens,
        stream: false,
      },
      opts,
      signal,
    );
    const text = stripThinking(
      parsed(zChatCompletion, json, 'chat').choices[0]?.message.content ?? '',
    );
    if (text === '') throw new AiProviderError('bad_response', 'AI provider returned no text');
    return text;
  };
}

/** Chat over Anthropic's Messages API: the system prompt travels outside the messages. */
function anthropicChat(endpoint: AiEndpoint, opts: HttpOptions): AiProvider['chat'] {
  return async (req, signal) => {
    const system = req.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const json = await postJson(
      `${endpoint.baseUrl}/v1/messages`,
      { 'x-api-key': endpoint.apiKey ?? '', 'anthropic-version': '2023-06-01' },
      {
        model: endpoint.model,
        max_tokens: req.maxTokens,
        ...(system ? { system } : {}),
        messages: req.messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({ role: m.role, content: m.content })),
      },
      opts,
      signal,
    );
    const text = stripThinking(
      parsed(zAnthropicMessage, json, 'messages')
        .content.filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join(''),
    );
    if (text === '') throw new AiProviderError('bad_response', 'AI provider returned no text');
    return text;
  };
}

/** Embeddings over `POST {base}/embeddings`; inputs go in one batch. */
function openAiEmbed(endpoint: AiEndpoint, opts: HttpOptions): AiProvider['embed'] {
  return async (inputs, signal) => {
    if (inputs.length === 0) return [];
    const json = await postJson(
      `${endpoint.baseUrl}/embeddings`,
      bearer(endpoint),
      { model: endpoint.model, input: inputs },
      opts,
      signal,
    );
    const { data } = parsed(zEmbeddings, json, 'embeddings');
    if (data.length !== inputs.length) {
      throw new AiProviderError('bad_response', 'AI provider returned the wrong number of vectors');
    }
    // `index` is the contract; the array order is only what servers usually do.
    const ordered = data.every((d) => d.index !== undefined)
      ? [...data].sort((a, b) => (a.index as number) - (b.index as number))
      : data;
    const vectors = ordered.map((d) => d.embedding);
    const dims = vectors[0]?.length ?? 0;
    if (
      dims === 0 ||
      vectors.some((v) => v.length !== dims || v.some((x) => !Number.isFinite(x)))
    ) {
      throw new AiProviderError('bad_response', 'AI provider returned malformed vectors');
    }
    return vectors;
  };
}

const notConfigured = (what: string) => () =>
  Promise.reject(new AiProviderError('misconfigured', `No ${what} model is configured`));

/** The provider the deploy configured, as plain HTTP — no SDK, nothing else on the wire. */
export function createAiProvider(ai: AiConfig, opts: Omit<HttpOptions, 'timeoutMs'>): AiProvider {
  const http: HttpOptions = { ...opts, timeoutMs: ai.timeoutMs };
  return {
    chat: !ai.chat
      ? notConfigured('chat')
      : ai.chat.provider === 'anthropic'
        ? anthropicChat(ai.chat, http)
        : openAiChat(ai.chat, http),
    embed: ai.embeddings ? openAiEmbed(ai.embeddings, http) : notConfigured('embedding'),
  };
}
