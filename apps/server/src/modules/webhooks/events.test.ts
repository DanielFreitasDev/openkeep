import type { FullNote, WsEvent, WsEventType } from '@openkeep/shared';
import { WEBHOOK_EVENTS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { signPayload, verifySignature } from './delivery.js';
import { toWebhookEvent } from './events.js';

const note = { id: '018f0000-0000-7000-8000-000000000001' } as FullNote;

describe('toWebhookEvent', () => {
  it('folds every content event into one "the note changed"', () => {
    const contentEvents: WsEvent[] = [
      { type: 'note.updated', payload: { id: note.id } as never },
      { type: 'item.added', payload: { noteId: note.id } as never },
      { type: 'items.replaced', payload: { noteId: note.id } as never },
      { type: 'attachment.removed', payload: { noteId: note.id } as never },
    ];
    for (const event of contentEvents) {
      expect(toWebhookEvent(event)).toEqual({ event: 'note.updated', noteId: note.id });
    }
  });

  it('treats per-user state, labels and reminders as one state change', () => {
    expect(
      toWebhookEvent({ type: 'note.labels_changed', payload: { id: note.id } as never }),
    ).toEqual({ event: 'note.state_changed', noteId: note.id });
    expect(toWebhookEvent({ type: 'reminder.set', payload: { noteId: note.id } as never })).toEqual(
      {
        event: 'note.state_changed',
        noteId: note.id,
      },
    );
  });

  it('calls a deletion a deletion only when the note is really gone', () => {
    expect(
      toWebhookEvent({ type: 'note.removed', payload: { id: note.id, reason: 'deleted' } }),
    ).toEqual({ event: 'note.deleted', noteId: note.id });
    // Losing access is not a deletion — the note is alive in its owner's account.
    expect(
      toWebhookEvent({ type: 'note.removed', payload: { id: note.id, reason: 'unshared' } }),
    ).toBeNull();
    expect(
      toWebhookEvent({ type: 'note.removed', payload: { id: note.id, reason: 'left' } }),
    ).toBeNull();
  });

  it('drops everything that has no note behind it', () => {
    expect(toWebhookEvent({ type: 'settings.updated', payload: {} })).toBeNull();
    expect(
      toWebhookEvent({ type: 'job.completed', payload: { jobId: 'x', kind: 'export' } }),
    ).toBeNull();
    // Thousands of notes at once, with no per-note event by design.
    expect(toWebhookEvent({ type: 'notes.purged', payload: { deleted: 9, labels: 2 } })).toBeNull();
  });
});

/**
 * Every internal event type, classified. `Record<WsEventType, …>` is the
 * guard: add a type to `WsEvent` and this file stops compiling until someone
 * decides whether it leaves the building — the same decision `toWebhookEvent`
 * makes silently with its `default: null`.
 */
const N = note.id;
const CLASSIFIED: Record<WsEventType, { event: WsEvent; out: string | null }> = {
  'note.added': { event: { type: 'note.added', payload: { note } }, out: 'note.created' },
  'note.converted': { event: { type: 'note.converted', payload: { note } }, out: 'note.created' },
  'note.updated': {
    event: { type: 'note.updated', payload: { id: N } as never },
    out: 'note.updated',
  },
  'item.added': {
    event: { type: 'item.added', payload: { noteId: N } as never },
    out: 'note.updated',
  },
  'item.updated': {
    event: { type: 'item.updated', payload: { noteId: N } as never },
    out: 'note.updated',
  },
  'item.removed': {
    event: { type: 'item.removed', payload: { noteId: N, itemId: 'i' } },
    out: 'note.updated',
  },
  'items.replaced': {
    event: { type: 'items.replaced', payload: { noteId: N } as never },
    out: 'note.updated',
  },
  'attachment.added': {
    event: { type: 'attachment.added', payload: { noteId: N } as never },
    out: 'note.updated',
  },
  'attachment.updated': {
    event: { type: 'attachment.updated', payload: { noteId: N } as never },
    out: 'note.updated',
  },
  'attachment.removed': {
    event: { type: 'attachment.removed', payload: { noteId: N, attachmentId: 'a' } },
    out: 'note.updated',
  },
  'note.state_changed': {
    event: { type: 'note.state_changed', payload: { id: N } as never },
    out: 'note.state_changed',
  },
  'note.labels_changed': {
    event: { type: 'note.labels_changed', payload: { id: N, labelIds: [] } },
    out: 'note.state_changed',
  },
  'reminder.set': {
    event: { type: 'reminder.set', payload: { noteId: N } as never },
    out: 'note.state_changed',
  },
  'reminder.deleted': {
    event: { type: 'reminder.deleted', payload: { noteId: N } },
    out: 'note.state_changed',
  },
  'reminder.dismissed': {
    event: { type: 'reminder.dismissed', payload: { noteId: N } },
    out: 'note.state_changed',
  },
  'reminder.fired': {
    event: { type: 'reminder.fired', payload: { noteId: N, title: 't', remindAt: 'x' } },
    out: 'reminder.fired',
  },
  'note.trashed': {
    event: { type: 'note.trashed', payload: { id: N, trashedAt: 'x' } },
    out: 'note.trashed',
  },
  'note.restored': { event: { type: 'note.restored', payload: { id: N } }, out: 'note.restored' },
  'note.removed': {
    event: { type: 'note.removed', payload: { id: N, reason: 'deleted' } },
    out: 'note.deleted',
  },
  // No note behind them, or "somebody else's" membership business.
  'note.lock_changed': {
    event: { type: 'note.lock_changed', payload: { id: N, locked: true } },
    out: null,
  },
  'notes.purged': {
    event: { type: 'notes.purged', payload: { deleted: 1, labels: 0 } },
    out: null,
  },
  'label.created': { event: { type: 'label.created', payload: {} as never }, out: null },
  'label.renamed': { event: { type: 'label.renamed', payload: {} as never }, out: null },
  'label.merged': {
    event: { type: 'label.merged', payload: { merged: [], labels: [] } },
    out: null,
  },
  'label.deleted': {
    event: { type: 'label.deleted', payload: { labelId: 'l', labelIds: [] } },
    out: null,
  },
  'collaborator.added': {
    event: { type: 'collaborator.added', payload: { noteId: N } as never },
    out: null,
  },
  'collaborator.removed': {
    event: { type: 'collaborator.removed', payload: { noteId: N, userId: 'u' } },
    out: null,
  },
  'collaborator.role_changed': {
    event: {
      type: 'collaborator.role_changed',
      payload: { noteId: N, userId: 'u', role: 'viewer' },
    },
    out: null,
  },
  'settings.updated': { event: { type: 'settings.updated', payload: {} }, out: null },
  'job.progress': {
    event: { type: 'job.progress', payload: { jobId: 'j', progress: 1, total: 2 } },
    out: null,
  },
  'job.completed': {
    event: { type: 'job.completed', payload: { jobId: 'j', kind: 'import' } },
    out: null,
  },
  'job.failed': {
    event: { type: 'job.failed', payload: { jobId: 'j', kind: 'export' } },
    out: null,
  },
  'link_preview.resolved': {
    event: { type: 'link_preview.resolved', payload: { url: 'https://example.com' } },
    out: null,
  },
};

describe('toWebhookEvent, every event type', () => {
  it.each(Object.entries(CLASSIFIED))('classifies %s', (type, { event, out }) => {
    expect(event.type).toBe(type);
    const mapped = toWebhookEvent(event);
    if (out === null) {
      expect(mapped).toBeNull();
    } else {
      expect(mapped).toEqual({ event: out, noteId: N });
    }
  });

  it('never emits an event outside the published vocabulary', () => {
    const vocabulary = new Set(WEBHOOK_EVENTS);
    for (const { event } of Object.values(CLASSIFIED)) {
      const mapped = toWebhookEvent(event);
      if (mapped) expect(vocabulary.has(mapped.event)).toBe(true);
    }
  });

  it('keeps reminder.fired its own event, apart from state changes', () => {
    expect(
      toWebhookEvent({ type: 'reminder.fired', payload: { noteId: N, title: 't', remindAt: 'x' } }),
    ).toEqual({ event: 'reminder.fired', noteId: N });
  });
});

describe('the signature', () => {
  const secret = 'okw_test-secret';
  const body = JSON.stringify({ hello: 'world' });

  it('covers the timestamp as well as the body, so a replay is detectable', () => {
    expect(signPayload(secret, '100', body)).not.toBe(signPayload(secret, '101', body));
  });

  it('verifies what it signed and refuses another key', () => {
    const sig = `sha256=${signPayload(secret, '100', body)}`;
    expect(verifySignature(secret, '100', body, sig)).toBe(true);
    expect(verifySignature('okw_other', '100', body, sig)).toBe(false);
    expect(verifySignature(secret, '100', `${body} `, sig)).toBe(false);
    // Length mismatch must not throw out of timingSafeEqual.
    expect(verifySignature(secret, '100', body, 'sha256=short')).toBe(false);
  });
});
