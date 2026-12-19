import { describe, expect, it } from 'vitest';
import { createMetrics, trackJob } from './metrics.js';

/** One counter sample as the scrape would print it, or undefined if never touched. */
async function jobRuns(
  metrics: ReturnType<typeof createMetrics>,
  queue: string,
  outcome: string,
): Promise<number | undefined> {
  const { values } = await metrics.jobRuns.get();
  return values.find((v) => v.labels.queue === queue && v.labels.outcome === outcome)?.value;
}

describe('trackJob', () => {
  it('counts a finished run as a success and hands back its result', async () => {
    const metrics = createMetrics();
    const result = await trackJob(metrics, 'purge-trash', async () => 42);
    expect(result).toBe(42);
    expect(await jobRuns(metrics, 'purge-trash', 'success')).toBe(1);
    expect(await jobRuns(metrics, 'purge-trash', 'failure')).toBeUndefined();
  });

  it('counts a throw as a failure and still lets pg-boss see the error', async () => {
    const metrics = createMetrics();
    const boom = new Error('boom');
    await expect(
      trackJob(metrics, 'webhook-deliver', async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await jobRuns(metrics, 'webhook-deliver', 'failure')).toBe(1);
    expect(await jobRuns(metrics, 'webhook-deliver', 'success')).toBeUndefined();
  });

  it('keeps one series per queue and per outcome, and times every run', async () => {
    const metrics = createMetrics();
    await trackJob(metrics, 'a', async () => {});
    await trackJob(metrics, 'a', async () => {});
    await trackJob(metrics, 'b', async () => {});
    await trackJob(metrics, 'a', async () => {
      throw new Error('x');
    }).catch(() => {});

    expect(await jobRuns(metrics, 'a', 'success')).toBe(2);
    expect(await jobRuns(metrics, 'a', 'failure')).toBe(1);
    expect(await jobRuns(metrics, 'b', 'success')).toBe(1);

    const text = await metrics.registry.metrics();
    expect(text).toContain('openkeep_job_runs_total{queue="a",outcome="success"} 2');
    expect(text).toContain('openkeep_job_runs_total{queue="a",outcome="failure"} 1');
    // The failed run is timed too: 3 runs of "a".
    expect(text).toContain('openkeep_job_duration_seconds_count{queue="a"} 3');
  });

  it('is a plain pass-through when metrics are off', async () => {
    await expect(trackJob(undefined, 'q', async () => 'ok')).resolves.toBe('ok');
    await expect(
      trackJob(undefined, 'q', async () => {
        throw new Error('still thrown');
      }),
    ).rejects.toThrow('still thrown');
  });
});
