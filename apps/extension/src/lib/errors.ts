export type ClipErrorCode =
  | 'not_configured'
  | 'permission_missing'
  | 'network'
  | 'timeout'
  | 'redirect'
  | 'not_openkeep'
  | 'unauthorized'
  | 'forbidden'
  | 'cross_site'
  | 'rate_limited'
  | 'invalid_note'
  | 'quota'
  | 'server'
  | 'unexpected';

/** Errors whose usual cure is on the options page, so the UI can offer the way there. */
const NEEDS_SETTINGS: ReadonlySet<ClipErrorCode> = new Set([
  'not_configured',
  'permission_missing',
  'redirect',
  'not_openkeep',
  'unauthorized',
  'cross_site',
  'network',
  'timeout',
]);

export class ClipError extends Error {
  readonly code: ClipErrorCode;
  readonly status: number | undefined;

  constructor(code: ClipErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ClipError';
    this.code = code;
    this.status = status;
  }

  get needsSettings(): boolean {
    return NEEDS_SETTINGS.has(this.code);
  }
}

function field(body: unknown, key: 'detail' | 'title' | 'code'): string {
  if (typeof body !== 'object' || body === null) return '';
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : '';
}

/** What a non-2xx answer means for the person clipping, in plain words. */
export function errorFromResponse(status: number, body: unknown): ClipError {
  const text = field(body, 'detail') || field(body, 'title');
  const code = field(body, 'code');
  if (status === 401) {
    return new ClipError(
      'unauthorized',
      'The instance did not accept the token — it may have been revoked, expired or mistyped. Create a new one in OpenKeep (account menu → API tokens) and paste it in the options.',
      status,
    );
  }
  if (status === 403) {
    if (/cross-(site|origin)/i.test(text)) {
      return new ClipError(
        'cross_site',
        'The instance refused the request as cross-site. Make sure the address in the options is exactly the one the instance is configured with (APP_URL).',
        status,
      );
    }
    return new ClipError('forbidden', text || 'The instance refused this request.', status);
  }
  if (status === 404) {
    return new ClipError(
      'not_openkeep',
      'That address answered, but it does not look like an OpenKeep instance (the API was not found).',
      status,
    );
  }
  if (status === 429) {
    return new ClipError(
      'rate_limited',
      'The instance says there were too many requests. Wait a minute and try again.',
      status,
    );
  }
  if (status === 413 || code === 'storage_quota_exceeded' || code === 'payload_too_large') {
    return new ClipError(
      'quota',
      text || 'The note is too large, or your storage quota is full.',
      status,
    );
  }
  if (status === 409 || status === 400 || status === 422) {
    return new ClipError(
      'invalid_note',
      `The instance did not accept the note${text ? `: ${text}` : '.'}`,
      status,
    );
  }
  if (status >= 500) {
    return new ClipError(
      'server',
      `The instance had a problem (HTTP ${status}). Try again in a moment; if it keeps happening, check its logs.`,
      status,
    );
  }
  return new ClipError(
    'unexpected',
    `Unexpected answer from the instance (HTTP ${status}).`,
    status,
  );
}

/** A request that never produced an answer. */
export function errorFromFetchFailure(err: unknown, host: string): ClipError {
  if (err instanceof ClipError) return err;
  const name = err instanceof Error ? err.name : '';
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new ClipError(
      'timeout',
      `${host} did not answer in time. Check that the instance is running and reachable from this computer.`,
    );
  }
  return new ClipError(
    'network',
    `Could not reach ${host}. Check the address, your connection, and that the instance is online. (An https:// address needs a valid certificate.)`,
  );
}
