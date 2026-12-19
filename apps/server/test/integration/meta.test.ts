import type { InstanceMeta } from '@openkeep/shared';
import { afterAll, describe, expect, it } from 'vitest';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('GET /api/meta', () => {
  let t: TestApp | undefined;
  afterAll(async () => {
    await t?.close();
  });

  it('tells the client how long the trash keeps a note, from TRASH_RETENTION_DAYS', async () => {
    t = await createTestApp({ TRASH_RETENTION_DAYS: '30' });
    const res = await t.app.inject({ method: 'GET', url: '/api/meta' });
    expect(res.statusCode).toBe(200);
    expect((res.json() as InstanceMeta).trashRetentionDays).toBe(30);
  });

  it('keeps Keep parity (7 days) when nothing is configured', async () => {
    const plain = await createTestApp();
    try {
      const res = await plain.app.inject({ method: 'GET', url: '/api/meta' });
      expect((res.json() as InstanceMeta).trashRetentionDays).toBe(7);
    } finally {
      await plain.close();
    }
  });
});
