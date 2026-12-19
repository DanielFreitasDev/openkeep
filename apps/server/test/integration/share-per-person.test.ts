import type { FullNote } from '@openkeep/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * SHARE-02, measured on keep.google.com with two accounts (2026-12-19): a
 * collaborator's colour, pin and labels are theirs alone, and the owner's are
 * the owner's (the Help Center adds archive and reminders). A note just shared
 * with someone waits for their answer to "This note has been shared with you":
 * "Open note" accepts it, "Delete note" removes it for them only.
 */
describe('shared notes: per-person state and the first-open question', () => {
  let t: TestApp;
  let owner: string;
  let friend: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('owner-pp@example.test', 'Owner');
    friend = await t.signUp('friend-pp@example.test', 'Friend');
  });
  afterAll(async () => {
    await t.close();
  });

  const list = async (cookie: string) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } })
    ).json() as FullNote[];
  const find = async (cookie: string, id: string) => (await list(cookie)).find((n) => n.id === id);

  const sharedNote = async (title: string) => {
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: owner },
        payload: { title, bodyHtml: '<p>body</p>' },
      })
    ).json() as FullNote;
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: owner },
      payload: { email: 'friend-pp@example.test' },
    });
    expect(res.statusCode).toBe(201);
    return note;
  };

  const state = (cookie: string, id: string, payload: Record<string, unknown>) =>
    t.app.inject({ method: 'PATCH', url: `/api/notes/${id}/state`, headers: { cookie }, payload });

  it('a note just shared waits for the collaborator, never for the owner', async () => {
    const before = Date.now();
    const note = await sharedNote('Pending');
    const mine = await find(owner, note.id);
    const theirs = await find(friend, note.id);
    expect(mine?.pendingShareAt).toBeNull();
    expect(theirs?.pendingShareAt).not.toBeNull();
    expect(new Date(theirs!.pendingShareAt!).getTime()).toBeGreaterThanOrEqual(before - 1000);
    // The overlay names the owner: their address travels with the members.
    expect(theirs?.collaborators.find((c) => c.role === 'owner')?.email).toBe(
      'owner-pp@example.test',
    );
  });

  it('"Open note" accepts it, for this person only', async () => {
    const note = await sharedNote('Accept');
    const res = await state(friend, note.id, { pendingShareAt: null });
    expect(res.statusCode).toBe(200);
    expect(res.json().pendingShareAt).toBeNull();
    expect((await find(friend, note.id))?.pendingShareAt).toBeNull();
    // Only null is an answer: nobody can make a note look newly shared.
    const forged = await state(owner, note.id, { pendingShareAt: new Date().toISOString() });
    expect(forged.statusCode).toBe(400);
  });

  it('"Delete note" removes it for the collaborator and leaves the owner’s note whole', async () => {
    const note = await sharedNote('Decline');
    const friendId = (await find(owner, note.id))!.collaborators.find(
      (c) => c.role !== 'owner',
    )!.userId;
    const res = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/collaborators/${friendId}`,
      headers: { cookie: friend },
    });
    expect(res.statusCode).toBe(204);
    expect(await find(friend, note.id)).toBeUndefined();
    const ownerNote = await find(owner, note.id);
    expect(ownerNote?.title).toBe('Decline');
    expect(ownerNote?.bodyHtml).toBe('<p>body</p>');
    expect(ownerNote?.trashedAt).toBeNull();
    expect(ownerNote?.collaborators.map((c) => c.role)).toEqual(['owner']);
  });

  it('colour, pin, archive, labels and reminder are per person, both ways', async () => {
    const note = await sharedNote('Per person');
    await state(friend, note.id, { pendingShareAt: null });

    // The collaborator turns it red, pins and labels it (as measured on Keep) …
    await state(friend, note.id, { color: 'coral', pinned: true });
    const label = (
      await t.app.inject({
        method: 'POST',
        url: '/api/labels',
        headers: { cookie: friend },
        payload: { name: 'okp-teste' },
      })
    ).json() as { id: string };
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}/labels/${label.id}`,
      headers: { cookie: friend },
    });
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}/reminder`,
      headers: { cookie: friend },
      payload: { remindAt: new Date(Date.now() + 3600_000).toISOString(), timezone: 'UTC' },
    });
    // … and the owner archives it and colours it their own way.
    await state(owner, note.id, { archived: true, color: 'sage' });

    const theirs = await find(friend, note.id);
    const mine = await find(owner, note.id);
    expect(theirs).toMatchObject({ color: 'coral', pinned: true, archived: false });
    expect(theirs?.labelIds).toEqual([label.id]);
    expect(theirs?.reminder).not.toBeNull();
    expect(mine).toMatchObject({ color: 'sage', pinned: false, archived: true });
    expect(mine?.labelIds).toEqual([]);
    expect(mine?.reminder).toBeNull();
  });

  it('SHARE-06: a removed collaborator’s link to the note finds nothing, and no request-access flow', async () => {
    const note = await sharedNote('Removed');
    const friendId = (await find(owner, note.id))!.collaborators.find(
      (c) => c.role !== 'owner',
    )!.userId;
    await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/collaborators/${friendId}`,
      headers: { cookie: owner },
    });
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${note.id}`,
      headers: { cookie: friend },
    });
    // The same 404 as an id that never existed: the board shows, nothing more.
    expect(res.statusCode).toBe(404);
    expect(await find(friend, note.id)).toBeUndefined();
  });
});
