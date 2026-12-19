import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../../db/client.js';
import { AppError, errors } from '../../lib/errors.js';

const getNote = vi.fn();
vi.mock('../notes/service.js', () => ({ getNote: (...args: unknown[]) => getNote(...args) }));

const { buildPayload } = await import('./service.js');

const input = {
  deliveryId: 'd1',
  event: 'note.updated' as const,
  noteId: 'n1',
  occurredAt: '2026-12-19T00:00:00.000Z',
};
const db = {} as Db;

describe('buildPayload', () => {
  beforeEach(() => {
    getNote.mockReset();
  });

  it('carries the note read through the per-user path', async () => {
    getNote.mockResolvedValue({ id: 'n1', title: 'Hi' });
    expect((await buildPayload(db, 'u1', input)).note).toEqual({ id: 'n1', title: 'Hi' });
  });

  it.each([
    ['gone or not a member', errors.notFound()],
    ['forbidden', errors.forbidden()],
    ['protected', errors.noteLocked()],
  ])('delivers note: null when the note is %s', async (_, err) => {
    getNote.mockImplementation(async () => {
      throw err;
    });
    expect((await buildPayload(db, 'u1', input)).note).toBeNull();
  });

  it('lets an unexpected failure propagate, so the job retries', async () => {
    getNote.mockImplementation(async () => {
      throw new Error('connection terminated');
    });
    await expect(buildPayload(db, 'u1', input)).rejects.toThrow('connection terminated');
    getNote.mockImplementation(async () => {
      throw new AppError(500, 'internal_error', 'boom');
    });
    await expect(buildPayload(db, 'u1', input)).rejects.toThrow('boom');
  });
});
