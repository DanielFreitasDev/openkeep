import { describe, expect, it } from 'vitest';
import { ClipError, errorFromFetchFailure, errorFromResponse } from '../src/lib/errors';

const problem = (detail: string, code = '') => ({ title: 'T', detail, code });

describe('errorFromResponse', () => {
  it('401 means the token was not accepted and points to the cure', () => {
    const err = errorFromResponse(401, problem('Invalid or expired API token'));
    expect(err.code).toBe('unauthorized');
    expect(err.message).toMatch(/revoked, expired or mistyped/);
    expect(err.message).toMatch(/API tokens/);
    expect(err.needsSettings).toBe(true);
  });

  it('403 from the cross-site guard names the address mismatch', () => {
    const err = errorFromResponse(403, problem('Cross-site request rejected'));
    expect(err.code).toBe('cross_site');
    expect(err.message).toMatch(/APP_URL/);
    expect(err.needsSettings).toBe(true);
  });

  it('any other 403 passes the server text through', () => {
    const err = errorFromResponse(403, problem('Not allowed'));
    expect(err).toMatchObject({ code: 'forbidden', message: 'Not allowed' });
    expect(err.needsSettings).toBe(false);
  });

  it('404 means the address is not an OpenKeep API', () => {
    expect(errorFromResponse(404, undefined).code).toBe('not_openkeep');
  });

  it('429 asks to wait', () => {
    expect(errorFromResponse(429, undefined)).toMatchObject({ code: 'rate_limited' });
  });

  it('413 and quota errors are reported as quota', () => {
    expect(errorFromResponse(413, problem('Too big', 'payload_too_large')).code).toBe('quota');
    expect(errorFromResponse(413, problem('Full', 'storage_quota_exceeded')).message).toBe('Full');
  });

  it.each([400, 409, 422])('%i carries the server detail', (status) => {
    const err = errorFromResponse(status, problem('title is too long'));
    expect(err.code).toBe('invalid_note');
    expect(err.message).toContain('title is too long');
  });

  it('5xx is a server problem, not the user’s', () => {
    const err = errorFromResponse(502, '<html>Bad gateway</html>');
    expect(err).toMatchObject({ code: 'server', status: 502 });
    expect(err.needsSettings).toBe(false);
  });

  it('survives bodies that are not problem details', () => {
    for (const body of [undefined, null, 'text', 42, []]) {
      expect(errorFromResponse(400, body)).toBeInstanceOf(ClipError);
    }
  });
});

describe('errorFromFetchFailure', () => {
  it('names the host when the instance cannot be reached', () => {
    const err = errorFromFetchFailure(new TypeError('Failed to fetch'), 'keep.example.com');
    expect(err.code).toBe('network');
    expect(err.message).toContain('keep.example.com');
    expect(err.needsSettings).toBe(true);
  });

  it('tells a timeout from a refusal', () => {
    const abort = new DOMException('The operation was aborted', 'AbortError');
    expect(errorFromFetchFailure(abort, 'h').code).toBe('timeout');
    const timeout = new DOMException('signal timed out', 'TimeoutError');
    expect(errorFromFetchFailure(timeout, 'h').code).toBe('timeout');
  });

  it('keeps a ClipError as it is', () => {
    const original = new ClipError('redirect', 'x');
    expect(errorFromFetchFailure(original, 'h')).toBe(original);
  });
});
