import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { FullNote, WsEvent } from '@openkeep/shared';
import { ZipArchive } from 'archiver';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';
import { noteKeepSharees, noteMembers } from '../../src/db/schema/notes.js';
import { userSettings } from '../../src/db/schema/settings.js';
import { importTakeoutJob } from '../../src/jobs/index.js';
import {
  createJob,
  importMarkdownFiles,
  runExport,
  runTakeoutImport,
} from '../../src/modules/import-export/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const NO_QUOTA = { quotaBytes: null };
const OWNER = 'sh-owner@example.com';
const FRIEND = 'sh-friend@example.com';
const OTHER_FRIEND = 'sh-other@example.com';
const GHOST = 'nobody-here@example.com';

let stamp = Date.now() * 1000;
const nextStamp = () => stamp++;

/** Writes a Takeout-shaped zip holding these note payloads. */
async function takeoutZip(t: TestApp, notes: Record<string, unknown>[]): Promise<string> {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/openkeep-test-takeout`;
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `sharees-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`);
  const out = fs.createWriteStream(target);
  const archive = new ZipArchive({ zlib: { level: 1 } });
  archive.pipe(out);
  notes.forEach((note, i) => {
    archive.append(JSON.stringify({ createdTimestampUsec: nextStamp(), ...note }), {
      name: `Takeout/Keep/n${i}.json`,
    });
  });
  await archive.finalize();
  await once(out, 'close');
  const key = t.storage.newKey('zip');
  await t.storage.write('exports', key, fs.readFileSync(target));
  return key;
}

async function importNotes(
  t: TestApp,
  userId: string,
  notes: Record<string, unknown>[],
  realtime?: { publishToUsers: (ids: string[], event: WsEvent) => void },
) {
  const key = await takeoutZip(t, notes);
  const job = await createJob(t.db, userId, 'import', key);
  if (realtime) await importTakeoutJob(t.db, t.storage, job.id, NO_QUOTA, realtime);
  else await runTakeoutImport(t.db, t.storage, job.id, NO_QUOTA);
  return job.id;
}

describe('Takeout sharees: kept for the owner, shared only on request', () => {
  let t: TestApp;
  let ownerCookie: string;
  let friendCookie: string;
  let otherCookie: string;
  let ownerId: string;
  let friendId: string;

  const idOf = async (cookie: string) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })
    ).json().user.id as string;
  const notesOf = async (cookie: string) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } })
    ).json() as FullNote[];
  const noteTitled = async (cookie: string, title: string) => {
    const found = (await notesOf(cookie)).find((n) => n.title === title);
    if (!found) throw new Error(`no note titled ${title}`);
    return found;
  };
  const share = (cookie: string, noteId: string, body: Record<string, unknown> = {}) =>
    t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/keep-sharees/share`,
      headers: { cookie },
      payload: body,
    });

  beforeAll(async () => {
    t = await createTestApp();
    ownerCookie = await t.signUp(OWNER, 'Owner');
    friendCookie = await t.signUp(FRIEND, 'Friend');
    otherCookie = await t.signUp(OTHER_FRIEND, 'Other');
    ownerId = await idOf(ownerCookie);
    friendId = await idOf(friendCookie);
  });
  afterAll(async () => {
    await t.close();
  });

  it('imports the sharees as information: nobody is invited, nothing is published', async () => {
    const events: { userIds: string[]; event: WsEvent }[] = [];
    await importNotes(
      t,
      ownerId,
      [
        {
          title: 'Trip plan',
          textContent: 'flights',
          sharees: [
            { email: OWNER, isOwner: true, type: 'USER' },
            { email: ` ${FRIEND.toUpperCase()} `, type: 'USER' },
            { email: FRIEND, type: 'USER' }, // repeat
            { email: OTHER_FRIEND, type: 'USER' },
            { email: 'not-an-email', type: 'USER' },
            { email: OWNER, type: 'USER' }, // the owner without the flag
            { type: 'USER' },
            null,
          ],
        },
      ],
      { publishToUsers: (userIds, event) => events.push({ userIds, event }) },
    );

    const note = await noteTitled(ownerCookie, 'Trip plan');
    expect(note.keepSharees).toEqual([
      { email: FRIEND, type: 'USER' },
      { email: OTHER_FRIEND, type: 'USER' },
    ]);
    // Not a membership: mine alone.
    expect(note.collaborators.map((c) => c.role)).toEqual(['owner']);
    const members = await t.db.select().from(noteMembers).where(eq(noteMembers.noteId, note.id));
    expect(members.map((m) => m.userId)).toEqual([ownerId]);
    // Nobody else's board changed, and no event went anywhere but the owner's job feed.
    expect(await notesOf(friendCookie)).toEqual([]);
    expect(await notesOf(otherCookie)).toEqual([]);
    for (const e of events) expect(e.userIds).toEqual([ownerId]);
    expect(events.every((e) => e.event.type.startsWith('job.'))).toBe(true);
  });

  it('shows the information to the owner only', async () => {
    const note = await noteTitled(ownerCookie, 'Trip plan');
    const shared = await share(ownerCookie, note.id, { emails: [FRIEND] });
    expect(shared.statusCode).toBe(200);
    // Once a collaborator, the friend sees the note but not who else Keep had.
    const asFriend = await noteTitled(friendCookie, 'Trip plan');
    expect(asFriend.keepSharees).toBeUndefined();
    expect(asFriend.role).toBe('collaborator');
    // And cannot read or act on the list.
    expect((await share(friendCookie, note.id)).statusCode).toBe(403);
    const forget = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/keep-sharees`,
      headers: { cookie: friendCookie },
    });
    expect(forget.statusCode).toBe(403);
    // A stranger gets the no-oracle 404.
    expect((await share(otherCookie, note.id)).statusCode).toBe(404);
  });

  it('shares one person on request, through the ordinary collaborator path', async () => {
    await importNotes(t, ownerId, [
      { title: 'One by one', textContent: 'x', sharees: [{ email: FRIEND, type: 'USER' }] },
    ]);
    const note = await noteTitled(ownerCookie, 'One by one');

    const res = await share(ownerCookie, note.id, { emails: [FRIEND] });
    expect(res.json().results).toEqual([
      expect.objectContaining({
        email: FRIEND,
        outcome: 'shared',
        collaborator: expect.objectContaining({ userId: friendId, role: 'collaborator' }),
      }),
    ]);

    // The friend now has it, as an editor (Keep's collaborators could always edit).
    const asFriend = await noteTitled(friendCookie, 'One by one');
    expect(asFriend.role).toBe('collaborator');
    const edit = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${note.id}`,
      headers: { cookie: friendCookie },
      payload: { title: 'One by one (edited)' },
    });
    expect(edit.statusCode).toBe(200);
    // The remembered list stays (it is also what the export round-trips).
    expect((await noteTitled(ownerCookie, 'One by one (edited)')).keepSharees).toHaveLength(1);

    // A second click is harmless.
    const again = await share(ownerCookie, note.id, { emails: [FRIEND] });
    expect(again.json().results[0].outcome).toBe('already_shared');
  });

  it('can share as a viewer, and the viewer cannot edit', async () => {
    await importNotes(t, ownerId, [
      { title: 'Read only', textContent: 'x', sharees: [{ email: OTHER_FRIEND, type: 'USER' }] },
    ]);
    const note = await noteTitled(ownerCookie, 'Read only');
    const res = await share(ownerCookie, note.id, { role: 'viewer' });
    expect(res.json().results[0]).toMatchObject({ email: OTHER_FRIEND, outcome: 'shared' });
    expect((await noteTitled(otherCookie, 'Read only')).role).toBe('viewer');
    const edit = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${note.id}`,
      headers: { cookie: otherCookie },
      payload: { title: 'nope' },
    });
    expect(edit.statusCode).toBe(403);
  });

  it('shares with everyone at once and reports each person on their own', async () => {
    await importNotes(t, ownerId, [
      {
        title: 'Everyone',
        textContent: 'x',
        sharees: [
          { email: FRIEND },
          { email: GHOST }, // no account on this instance
          { email: OTHER_FRIEND }, // account that turned sharing off
        ],
      },
    ]);
    await t.db
      .update(userSettings)
      .set({ sharingEnabled: false })
      .where(eq(userSettings.userId, await idOf(otherCookie)));
    const note = await noteTitled(ownerCookie, 'Everyone');

    const res = await share(ownerCookie, note.id);
    expect(res.statusCode).toBe(200);
    const byEmail = Object.fromEntries(
      (res.json().results as { email: string; outcome: string }[]).map((r) => [r.email, r.outcome]),
    );
    expect(byEmail).toEqual({
      [FRIEND]: 'shared',
      [GHOST]: 'no_account',
      [OTHER_FRIEND]: 'not_accepting',
    });
    // One refusal did not stop the rest: the friend has it, the others do not.
    expect(await noteTitled(friendCookie, 'Everyone')).toMatchObject({ role: 'collaborator' });
    expect((await notesOf(otherCookie)).some((n) => n.title === 'Everyone')).toBe(false);
    expect((await noteTitled(ownerCookie, 'Everyone')).collaborators).toHaveLength(2);
    await t.db
      .update(userSettings)
      .set({ sharingEnabled: true })
      .where(eq(userSettings.userId, await idOf(otherCookie)));
  });

  it('refuses addresses Keep never recorded, and respects the owner switching sharing off', async () => {
    await importNotes(t, ownerId, [
      { title: 'Strict', textContent: 'x', sharees: [{ email: FRIEND }] },
    ]);
    const note = await noteTitled(ownerCookie, 'Strict');
    const stray = await share(ownerCookie, note.id, { emails: [OTHER_FRIEND] });
    expect(stray.json().results).toEqual([{ email: OTHER_FRIEND, outcome: 'failed' }]);
    expect((await notesOf(otherCookie)).some((n) => n.title === 'Strict')).toBe(false);

    await t.db
      .update(userSettings)
      .set({ sharingEnabled: false })
      .where(eq(userSettings.userId, ownerId));
    const off = await share(ownerCookie, note.id);
    expect(off.json().results[0].outcome).toBe('sharing_disabled');
    await t.db
      .update(userSettings)
      .set({ sharingEnabled: true })
      .where(eq(userSettings.userId, ownerId));

    expect((await share(ownerCookie, note.id, { emails: [] })).statusCode).toBe(400);
  });

  it('forgets one person or all of them', async () => {
    await importNotes(t, ownerId, [
      {
        title: 'Forgettable',
        textContent: 'x',
        sharees: [{ email: FRIEND }, { email: OTHER_FRIEND }, { email: GHOST }],
      },
    ]);
    const note = await noteTitled(ownerCookie, 'Forgettable');
    const one = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/keep-sharees?email=${encodeURIComponent(FRIEND.toUpperCase())}`,
      headers: { cookie: ownerCookie },
    });
    expect(one.statusCode).toBe(204);
    expect((await noteTitled(ownerCookie, 'Forgettable')).keepSharees?.map((s) => s.email)).toEqual(
      [GHOST, OTHER_FRIEND], // one instant, so listed by address
    );
    const all = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/keep-sharees`,
      headers: { cookie: ownerCookie },
    });
    expect(all.statusCode).toBe(204);
    expect((await noteTitled(ownerCookie, 'Forgettable')).keepSharees).toBeUndefined();
  });

  it('fills in the sharees of a note imported before they were kept, on re-import', async () => {
    // A fixed creation stamp: the fingerprint, and so the re-import, must match.
    const notes = [
      {
        title: 'Old import',
        textContent: 'x',
        createdTimestampUsec: 1721908800000000,
        sharees: [{ email: FRIEND }],
      },
    ];
    await importNotes(t, ownerId, notes);
    const first = await noteTitled(ownerCookie, 'Old import');
    // As if it had been imported by a version that did not keep them.
    await t.db.delete(noteKeepSharees).where(eq(noteKeepSharees.noteId, first.id));
    expect((await noteTitled(ownerCookie, 'Old import')).keepSharees).toBeUndefined();

    // Same archive again: the note is skipped as a duplicate, the sharees come back.
    await importNotes(t, ownerId, notes);
    const after = await noteTitled(ownerCookie, 'Old import');
    expect(after.id).toBe(first.id);
    expect(after.keepSharees).toEqual([{ email: FRIEND, type: null }]);
  });

  it('round-trips through the export: notes.json and markdown front matter', async () => {
    await importNotes(t, ownerId, [
      { title: 'Round trip', textContent: 'body', sharees: [{ email: FRIEND, type: 'USER' }] },
    ]);
    const job = await createJob(t.db, ownerId, 'export');
    await runExport(t.db, t.storage, job.id);
    const download = await t.app.inject({
      method: 'GET',
      url: `/api/jobs/${job.id}/download`,
      headers: { cookie: ownerCookie },
    });
    const entries = await readZip(download.rawPayload);
    const exported = JSON.parse(entries.get('notes.json') ?? '[]') as FullNote[];
    expect(exported.find((n) => n.title === 'Round trip')?.keepSharees).toEqual([
      { email: FRIEND, type: 'USER' },
    ]);
    const markdownName = [...entries.keys()].find(
      (k) => k.startsWith('markdown/') && entries.get(k)?.includes('# Round trip'),
    );
    expect(markdownName).toBeDefined();
    const markdown = entries.get(markdownName ?? '') ?? '';
    expect(markdown).toContain(`keep_sharees: ["${FRIEND}"]`);

    // …and the markdown import (into another account) restores them, still unshared.
    const otherId = await idOf(otherCookie);
    await importMarkdownFiles(t.db, otherId, [{ fileName: 'Round trip.md', text: markdown }]);
    const restored = await noteTitled(otherCookie, 'Round trip');
    expect(restored.keepSharees).toEqual([{ email: FRIEND, type: null }]);
    expect(restored.collaborators.map((c) => c.role)).toEqual(['owner']);
    expect(
      await t.db
        .select()
        .from(noteMembers)
        .where(and(eq(noteMembers.noteId, restored.id), eq(noteMembers.userId, friendId))),
    ).toHaveLength(0);
  });

  it('survives a hand-edited markdown file with junk in keep_sharees', async () => {
    const otherId = await idOf(otherCookie);
    await importMarkdownFiles(t.db, otherId, [
      {
        fileName: 'junk.md',
        text: `---\nkeep_sharees: [not-an-email, "${FRIEND}", "${OTHER_FRIEND}", ${'x'.repeat(400)}@e.com]\n---\n# Junk sharees\n\nhi\n`,
      },
    ]);
    // The importing account's own address is dropped, junk too.
    expect(
      (await noteTitled(otherCookie, 'Junk sharees')).keepSharees?.map((s) => s.email),
    ).toEqual([FRIEND]);
  });
});

async function readZip(buffer: Buffer): Promise<Map<string, string>> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zf) => (err ? reject(err) : resolve(zf))),
  );
  const out = new Map<string, string>();
  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: yauzl.Entry) => {
      if (entry.fileName.endsWith('/')) return zip.readEntry();
      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return reject(err);
        const chunks: Buffer[] = [];
        stream.on('data', (c: Buffer) => chunks.push(c));
        stream.on('end', () => {
          out.set(entry.fileName, Buffer.concat(chunks).toString('utf8'));
          zip.readEntry();
        });
      });
    });
    zip.on('end', resolve);
    zip.on('error', reject);
    zip.readEntry();
  });
  return out;
}
