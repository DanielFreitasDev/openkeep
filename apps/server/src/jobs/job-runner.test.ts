import { describe, expect, it, vi } from 'vitest';
import type { ErrorReporter } from '../lib/error-reporting.js';
import { jobRunner } from './index.js';

function reporter() {
  const captureException = vi.fn();
  const fake: ErrorReporter = {
    enabled: true,
    captureException,
    captureClientReport: () => {},
    flush: async () => {},
  };
  return { fake, captureException };
}

describe('jobRunner', () => {
  it('returns the body’s result and reports nothing on success', async () => {
    const { fake, captureException } = reporter();
    await expect(jobRunner(undefined, fake)('purge-trash', async () => 7)).resolves.toBe(7);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('reports a failed job with its queue, and still fails it so pg-boss sees it', async () => {
    const { fake, captureException } = reporter();
    const boom = new Error('worker blew up');
    await expect(
      jobRunner(undefined, fake)('fire-reminders', async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(captureException).toHaveBeenCalledWith(boom, { source: 'job', queue: 'fire-reminders' });
  });

  it('does not report a webhook delivery that failed because the receiver is down', async () => {
    const { fake, captureException } = reporter();
    await expect(
      jobRunner(undefined, fake)('webhook-deliver', async () => {
        throw new Error('receiver answered 503');
      }),
    ).rejects.toThrow('503');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('works with no reporter at all', async () => {
    await expect(
      jobRunner(undefined, undefined)('x', async () => {
        throw new Error('plain');
      }),
    ).rejects.toThrow('plain');
  });
});
