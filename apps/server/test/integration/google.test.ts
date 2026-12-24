import type { FullNote, GoogleDocCopy, GoogleIntegration } from '@openkeep/shared';
import { GOOGLE_SCOPES } from '@openkeep/shared';
import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { account, user } from '../../src/db/schema/auth.js';
import { googleTaskLinks } from '../../src/db/schema/google.js';
import { reminders } from '../../src/db/schema/reminders.js';
import { dayIn } from '../../src/lib/recurrence.js';
import { syncReminderTask } from '../../src/modules/google/tasks.js';
import { fireDueReminders } from '../../src/modules/reminders/service.js';
import type { FakeGoogle } from '../fake-google.js';
import { FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, startFakeGoogle } from '../fake-google.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const APP = 'http://localhost:5173';
const TZ = 'America/Fortaleza';

let addressSeq = 0;
/** /api/auth POSTs are limited per client; each flow gets its own address. */
const nextAddress = () => `10.92.${Math.floor(addressSeq / 250)}.${(addressSeq++ % 250) + 1}`;

const cookieHeader = (cookies: { name: string; value: string }[]) =>
  cookies.map((c) => `${c.name}=${c.value}`).join('; ');

describe('Google integrations, instance without Google', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('plain@example.com', 'Plain');
  });
  afterAll(async () => {
    await t.close();
  });

  it('says it is unavailable and offers nothing', async () => {
    const status = await t.app.inject({
      method: 'GET',
      url: '/api/integrations/google',
      headers: { cookie },
    });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({
      available: false,
      status: 'disconnected',
      docs: false,
      tasks: false,
      tasksSync: false,
    });

    const note = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'x' },
    });
    const id = (note.json() as FullNote).id;
    for (const [method, url, payload] of [
      ['POST', `/api/notes/${id}/google-docs`, undefined],
      ['PUT', '/api/integrations/google/tasks-sync', { enabled: true }],
      ['POST', '/api/integrations/google/disconnect', undefined],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        headers: { cookie },
        ...(payload ? { payload } : {}),
      });
      expect(res.statusCode, url).toBe(404);
    }
  });
});

describe('Google integrations', () => {
  let fake: FakeGoogle;
  let t: TestApp;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    fake = await startFakeGoogle();
    t = await createTestApp(
      {
        GOOGLE_CLIENT_ID: FAKE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: FAKE_CLIENT_SECRET,
        GOOGLE_TEST_ORIGIN: fake.origin,
      },
      // pg-boss stands in as "run it now", so the test can assert the task.
      ({ db, config }) => ({
        enqueueGoogleTasksSync: async ({ userId, noteId }) => {
          await syncReminderTask({ db, config }, userId, noteId);
        },
      }),
    );
    alice = await t.signUp('alice@example.com', 'Alice');
    bob = await t.signUp('bob@example.com', 'Bob');
    fake.accounts.set('alice@example.com', {
      sub: 'g-alice',
      email: 'alice@example.com',
      name: 'Alice',
    });
    fake.accounts.set('bob@example.com', { sub: 'g-bob', email: 'bob@example.com', name: 'Bob' });
    fake.accounts.set('mallory@example.com', {
      sub: 'g-mallory',
      email: 'mallory@example.com',
      name: 'Mallory',
    });
  });
  afterAll(async () => {
    await t?.close();
    await fake?.close();
  });

  const req = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    as: string,
    payload?: unknown,
  ) =>
    t.app.inject({
      method,
      url,
      headers: { cookie: as },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  const status = async (as: string) =>
    (await req('GET', '/api/integrations/google', as)).json() as GoogleIntegration;

  const createNote = async (as: string, body: Record<string, unknown>) => {
    const res = await req('POST', '/api/notes', as, body);
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const userId = async (email: string) => {
    const [row] = await t.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    return row!.id;
  };

  const googleRow = async (email: string) => {
    const [row] = await t.db
      .select()
      .from(account)
      .where(and(eq(account.userId, await userId(email)), eq(account.providerId, 'google')));
    return row;
  };

  /**
   * "Connect": Better Auth's linkSocial with the extra scope, Google's consent
   * screen (the fake, answering as `email`), and Better Auth's callback.
   */
  const connect = async (as: string, email: string | 'deny', scopes: string[]) => {
    const remoteAddress = nextAddress();
    fake.next = email;
    const start = await t.app.inject({
      method: 'POST',
      url: '/api/auth/link-social',
      remoteAddress,
      headers: { cookie: as, origin: APP },
      payload: {
        provider: 'google',
        scopes,
        callbackURL: '/?note=back',
        errorCallbackURL: '/?google=error',
        disableRedirect: true,
        loginHint: email,
        additionalParams: { access_type: 'offline', prompt: 'consent' },
      },
    });
    expect(start.statusCode, start.body).toBe(200);
    const authorizeUrl = new URL(start.json().url as string);
    expect(authorizeUrl.origin).toBe('https://accounts.google.com');
    const consent = await fetch(authorizeUrl, { redirect: 'manual' });
    expect(consent.status).toBe(302);
    const callback = new URL(consent.headers.get('location') ?? '');
    expect(callback.pathname).toBe('/api/auth/callback/google');
    const done = await t.app.inject({
      method: 'GET',
      url: callback.pathname + callback.search,
      remoteAddress,
      headers: { cookie: `${as}; ${cookieHeader(start.cookies)}` },
    });
    expect(done.statusCode, done.body).toBe(302);
    return { authorizeUrl, location: done.headers.location as string };
  };

  const copy = (as: string, noteId: string, body?: { noteIds?: string[]; name?: string }) =>
    req('POST', `/api/notes/${noteId}/google-docs`, as, body);

  describe('connecting', () => {
    it('starts disconnected', async () => {
      expect(await status(alice)).toEqual({
        available: true,
        status: 'disconnected',
        docs: false,
        tasks: false,
        tasksSync: false,
      });
    });

    it('asks Google for the one scope the feature needs, offline, with the earlier grants', async () => {
      const { authorizeUrl, location } = await connect(alice, 'alice@example.com', [
        GOOGLE_SCOPES.docs,
      ]);
      const params = authorizeUrl.searchParams;
      expect(params.get('scope')?.split(' ')).toEqual(
        expect.arrayContaining(['openid', 'email', 'profile', GOOGLE_SCOPES.docs]),
      );
      expect(params.get('scope')).not.toContain(GOOGLE_SCOPES.tasks);
      expect(params.get('access_type')).toBe('offline');
      expect(params.get('prompt')).toBe('consent');
      expect(params.get('include_granted_scopes')).toBe('true');
      expect(params.get('login_hint')).toBe('alice@example.com');
      expect(params.get('code_challenge_method')).toBe('S256');
      expect(location).toBe('/?note=back');

      expect(await status(alice)).toMatchObject({ status: 'connected', docs: true, tasks: false });
    });

    it('keeps the tokens on the server, encrypted', async () => {
      const row = await googleRow('alice@example.com');
      expect(row?.refreshToken).toBeTruthy();
      expect(row?.accessToken).toBeTruthy();
      expect(row?.refreshToken).not.toMatch(/^1\/\/fake-/);
      expect(row?.accessToken).not.toMatch(/^ya29\./);
      const res = await req('GET', '/api/integrations/google', alice);
      expect(res.body).not.toMatch(/ya29\.|1\/\/fake-/);
    });

    it('turns down a Google account with another email, and says why', async () => {
      const { location } = await connect(bob, 'mallory@example.com', [GOOGLE_SCOPES.docs]);
      expect(location).toContain('/?google=error');
      expect(location).toContain('error=email_does_not_match');
      expect((await status(bob)).status).toBe('disconnected');
    });

    it('comes back disconnected when the person cancels at Google', async () => {
      const { location } = await connect(bob, 'deny', [GOOGLE_SCOPES.docs]);
      expect(location).toContain('error=access_denied');
      expect((await status(bob)).status).toBe('disconnected');
    });

    it('refuses personal access tokens on every integration route', async () => {
      const token = await req('POST', '/api/tokens', alice, { name: 'cli' });
      const secret = (token.json() as { token: string }).token;
      const res = await t.app.inject({
        method: 'GET',
        url: '/api/integrations/google',
        headers: { authorization: `Bearer ${secret}` },
      });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('Copy to Google Docs', () => {
    beforeEach(() => {
      fake.docs.length = 0;
    });

    it('creates a Doc: pictures first, an empty line, the title as a bold heading, then the body', async () => {
      const note = await createNote(alice, {
        title: 'Trip <plan>',
        bodyHtml:
          '<p>Pack <strong>light</strong></p><p>See <a href="?note=0190a5f0-0000-7000-8000-000000000001">the list</a></p>',
      });
      const png = await sharp({
        create: { width: 2000, height: 1000, channels: 3, background: { r: 10, g: 120, b: 200 } },
      })
        .png()
        .toBuffer();
      const boundary = 'okboundary123';
      const upload = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments`,
        headers: {
          cookie: alice,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
          ),
          png,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
      expect(upload.statusCode, upload.body).toBe(201);

      const res = await copy(alice, note.id);
      expect(res.statusCode, res.body).toBe(200);
      const body = res.json() as GoogleDocCopy;
      expect(fake.docs).toHaveLength(1);
      const doc = fake.docs[0]!;
      expect(body).toEqual({
        documentId: doc.id,
        url: `https://docs.google.com/document/d/${doc.id}/edit`,
      });
      expect(doc.sub).toBe('g-alice');
      expect(doc.name).toBe('Trip <plan>');
      expect(doc.mimeType).toBe('application/vnd.google-apps.document');
      const img = doc.html.indexOf('<img src="data:image/jpeg;base64,');
      const blank = doc.html.indexOf('<p><br></p>');
      const heading = doc.html.indexOf('<h1><b>Trip &lt;plan&gt;</b></h1>');
      const text = doc.html.indexOf('<p>Pack <strong>light</strong></p>');
      expect(img).toBeGreaterThan(-1);
      expect(img).toBeLessThan(blank);
      expect(blank).toBeLessThan(heading);
      expect(heading).toBeLessThan(text);
      // As wide as Keep shows a note's only picture, aspect kept.
      expect(doc.html).toContain('width="600" height="300"');
      // A link to another note leads back to OpenKeep.
      expect(doc.html).toContain(`href="${APP}/?note=0190a5f0-0000-7000-8000-000000000001"`);
    });

    it('copies a checklist with its ticks', async () => {
      const note = await createNote(alice, {
        type: 'list',
        title: 'Groceries',
        items: [
          { text: 'Milk', checked: false },
          { text: 'Eggs', checked: true },
          { text: 'Free range', checked: false, indent: 1 },
        ],
      });
      expect((await copy(alice, note.id)).statusCode).toBe(200);
      const html = fake.docs[0]!.html;
      expect(html).toContain('<p>☐ Milk</p>');
      expect(html).toContain('<p>☑ <s>Eggs</s></p>');
      expect(html).toContain('<p style="margin-left:36pt">☐ Free range</p>');
      expect(html).not.toContain('<img');
    });

    it('makes one Doc of several notes, in the order given, under the name given', async () => {
      const trip = await createNote(alice, { title: 'Trip', bodyHtml: '<p>pack</p>' });
      const food = await createNote(alice, { title: 'Food', bodyHtml: '<p>eat</p>' });
      const name = 'Documento do OpenKeep';
      const res = await copy(alice, food.id, { noteIds: [trip.id], name });
      expect(res.statusCode, res.body).toBe(200);
      expect(fake.docs).toHaveLength(1);
      expect(fake.docs[0]).toMatchObject({ name });
      expect(fake.docs[0]!.html).toContain(
        '<h1><b>Food</b></h1><p>eat</p><br><br><h1><b>Trip</b></h1><p>pack</p>',
      );

      // One that is not theirs stops the lot.
      const bobNote = await createNote(bob, { title: 'Bob' });
      expect((await copy(alice, trip.id, { noteIds: [bobNote.id] })).statusCode).toBe(404);
      expect(fake.docs).toHaveLength(1);
    });

    it('refreshes an expired access token on the way', async () => {
      const note = await createNote(alice, { title: 'Later' });
      const before = (await googleRow('alice@example.com'))?.accessToken;
      fake.expireAccessTokens();
      // The stored expiry still says "fresh"; Google's 401 is what triggers the refresh.
      const res = await copy(alice, note.id);
      expect(res.statusCode, res.body).toBe(200);
      const after = (await googleRow('alice@example.com'))?.accessToken;
      expect(after).not.toBe(before);
      expect(fake.calls.filter((c) => c === 'POST /token').length).toBeGreaterThan(0);
    });

    it('refreshes before calling when the stored token has expired', async () => {
      const note = await createNote(alice, { title: 'Expired' });
      await t.db
        .update(account)
        .set({ accessTokenExpiresAt: new Date(Date.now() - 1000) })
        .where(eq(account.id, (await googleRow('alice@example.com'))!.id));
      const calls = fake.calls.length;
      expect((await copy(alice, note.id)).statusCode).toBe(200);
      expect(fake.calls.slice(calls)).toEqual(['POST /token', 'POST /upload/drive/v3/files']);
    });

    it('reports a quota error as Google being unavailable, not as a lost connection', async () => {
      const note = await createNote(alice, { title: 'Busy' });
      fake.failNext(/upload/, 403, {
        error: { code: 403, errors: [{ reason: 'userRateLimitExceeded' }] },
      });
      const res = await copy(alice, note.id);
      expect(res.statusCode).toBe(502);
      expect(res.json()).toMatchObject({ code: 'google_unavailable' });

      fake.failNext(/upload/, 500, { error: { code: 500, errors: [{ reason: 'backendError' }] } });
      expect((await copy(alice, note.id)).json()).toMatchObject({ code: 'google_unavailable' });
      expect((await status(alice)).status).toBe('connected');
    });

    it('says "not connected" to someone who never connected Google', async () => {
      const note = await createNote(bob, { title: 'Mine' });
      const res = await copy(bob, note.id);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'google_not_connected' });
    });

    it("never copies someone else's note, and uses each person's own Google", async () => {
      const aliceNote = await createNote(alice, { title: 'Private' });
      expect((await copy(bob, aliceNote.id)).statusCode).toBe(404);

      await connect(bob, 'bob@example.com', [GOOGLE_SCOPES.docs]);
      const bobNote = await createNote(bob, { title: 'Bob' });
      expect((await copy(bob, bobNote.id)).statusCode).toBe(200);
      expect(fake.docs.map((d) => [d.name, d.sub])).toEqual([['Bob', 'g-bob']]);
    });

    it('keeps a protected note behind its lock', async () => {
      const note = await createNote(alice, { title: 'Secret', bodyHtml: '<p>pin 1234</p>' });
      expect((await req('POST', `/api/notes/${note.id}/lock`, alice)).statusCode).toBe(200);
      await req('POST', '/api/protection/lock', alice);
      expect((await copy(alice, note.id)).statusCode).toBe(423);
      expect(fake.docs).toHaveLength(0);
    });

    it('asks again after Google revokes the grant, and works once reconnected', async () => {
      const note = await createNote(alice, { title: 'Again' });
      fake.revoke('alice@example.com');
      fake.expireAccessTokens();
      const res = await copy(alice, note.id);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'google_not_connected' });
      expect(await status(alice)).toMatchObject({ status: 'reconnect', docs: false });
      const row = await googleRow('alice@example.com');
      expect(row?.refreshToken).toBeNull();

      await connect(alice, 'alice@example.com', [GOOGLE_SCOPES.docs]);
      expect((await status(alice)).status).toBe('connected');
      expect((await copy(alice, note.id)).statusCode).toBe(200);
    });

    it('treats a scope the person un-ticked as not granted', async () => {
      const carol = await t.signUp('carol@example.com', 'Carol');
      fake.accounts.set('carol@example.com', {
        sub: 'g-carol',
        email: 'carol@example.com',
        name: 'Carol',
      });
      fake.untick = [GOOGLE_SCOPES.docs];
      await connect(carol, 'carol@example.com', [GOOGLE_SCOPES.docs]);
      expect(await status(carol)).toMatchObject({ docs: false });
      const note = await createNote(carol, { title: 'No' });
      expect((await copy(carol, note.id)).json()).toMatchObject({ code: 'google_not_connected' });
    });
  });

  describe('reminders in Google Tasks', () => {
    let dave: string;
    let daveId: string;

    const setReminder = (as: string, noteId: string, remindAt: string) =>
      req('PUT', `/api/notes/${noteId}/reminder`, as, { remindAt, timezone: TZ });
    const daveTasks = () => [...fake.tasks.values()].filter((task) => task.sub === 'g-dave');

    beforeAll(async () => {
      dave = await t.signUp('dave@example.com', 'Dave');
      daveId = await userId('dave@example.com');
      fake.accounts.set('dave@example.com', {
        sub: 'g-dave',
        email: 'dave@example.com',
        name: 'Dave',
      });
    });

    it('cannot be switched on without the Tasks grant', async () => {
      await connect(dave, 'dave@example.com', [GOOGLE_SCOPES.docs]);
      const res = await req('PUT', '/api/integrations/google/tasks-sync', dave, { enabled: true });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'google_not_connected' });
      expect((await status(dave)).tasksSync).toBe(false);
    });

    it('stays out of Google Tasks while the switch is off', async () => {
      await connect(dave, 'dave@example.com', [GOOGLE_SCOPES.tasks]);
      // Incremental: the Docs grant from before is still there.
      expect(await status(dave)).toMatchObject({ docs: true, tasks: true, tasksSync: false });
      const note = await createNote(dave, { title: 'Off' });
      expect((await setReminder(dave, note.id, '2027-03-01T11:00:00.000Z')).statusCode).toBe(200);
      expect(daveTasks()).toHaveLength(0);
    });

    it('backfills pending reminders when switched on', async () => {
      const res = await req('PUT', '/api/integrations/google/tasks-sync', dave, { enabled: true });
      expect(res.statusCode, res.body).toBe(200);
      expect((res.json() as GoogleIntegration).tasksSync).toBe(true);
      expect(daveTasks().map((task) => task.title)).toEqual(['Off']);
    });

    it("creates one task per reminder, in Keep's format, and updates it in place", async () => {
      fake.tasks.clear();
      await t.db.delete(googleTaskLinks).where(eq(googleTaskLinks.userId, daveId));
      const note = await createNote(dave, {
        title: 'OKP lembrete Tarefas',
        bodyHtml: '<p>teste sintético de lembrete</p>',
      });
      // 23:30 in Fortaleza on 1 March is already 2 March in UTC: the day is the reminder's own.
      expect((await setReminder(dave, note.id, '2027-03-02T02:30:00.000Z')).statusCode).toBe(200);
      const [task] = daveTasks();
      expect(task).toMatchObject({
        list: '@default',
        title: 'OKP lembrete Tarefas - teste sintético de lembrete',
        notes: `${APP}/?note=${note.id}`,
        due: '2027-03-01T00:00:00.000Z',
        status: 'needsAction',
      });

      await setReminder(dave, note.id, '2027-03-05T11:00:00.000Z');
      await req('POST', `/api/notes/${note.id}/reminder/snooze`, dave, {
        until: '2027-03-06T11:00:00.000Z',
      });
      // Running the job again changes nothing: it reconciles, it does not replay.
      await syncReminderTask({ db: t.db, config: t.config }, daveId, note.id);
      expect(daveTasks()).toHaveLength(1);
      expect(daveTasks()[0]).toMatchObject({ id: task!.id, due: '2027-03-06T00:00:00.000Z' });

      expect((await req('DELETE', `/api/notes/${note.id}/reminder`, dave)).statusCode).toBe(204);
      expect(daveTasks()).toHaveLength(0);
      const links = await t.db
        .select()
        .from(googleTaskLinks)
        .where(eq(googleTaskLinks.noteId, note.id));
      expect(links).toHaveLength(0);
    });

    it('ticks the task off with the reminder, and opens it again for the next time', async () => {
      fake.tasks.clear();
      const once = await createNote(dave, { title: 'Once' });
      await setReminder(dave, once.id, '2027-03-10T11:00:00.000Z');
      expect((await req('POST', `/api/notes/${once.id}/reminder/complete`, dave)).statusCode).toBe(
        200,
      );
      expect(daveTasks()).toMatchObject([{ status: 'completed', due: '2027-03-10T00:00:00.000Z' }]);
      await setReminder(dave, once.id, '2027-03-11T11:00:00.000Z');
      expect(daveTasks()).toMatchObject([{ status: 'needsAction' }]);

      fake.tasks.clear();
      const daily = await createNote(dave, { title: 'Daily' });
      const rang = new Date(Date.now() - 60_000);
      const day = (at: Date) => `${dayIn(at, TZ)}T00:00:00.000Z`;
      await req('PUT', `/api/notes/${daily.id}/reminder`, dave, {
        remindAt: rang.toISOString(),
        timezone: TZ,
        rrule: 'FREQ=DAILY',
      });
      await fireDueReminders(t.db);
      await syncReminderTask({ db: t.db, config: t.config }, daveId, daily.id);
      // Today's stays until somebody is done with it.
      expect(daveTasks()).toMatchObject([{ due: day(rang) }]);
      await req('POST', `/api/notes/${daily.id}/reminder/complete`, dave);
      expect(daveTasks()).toMatchObject([
        { status: 'needsAction', due: day(new Date(rang.getTime() + 86_400_000)) },
      ]);
    });

    it('takes the task along when its note goes to the trash, and brings it back', async () => {
      fake.tasks.clear();
      const note = await createNote(dave, { title: 'There and back' });
      await setReminder(dave, note.id, '2027-03-12T11:00:00.000Z');
      expect(daveTasks()).toHaveLength(1);
      await req('POST', `/api/notes/${note.id}/trash`, dave);
      expect(daveTasks()).toHaveLength(0);
      await req('POST', `/api/notes/${note.id}/restore`, dave);
      expect(daveTasks()).toMatchObject([{ title: 'There and back', status: 'needsAction' }]);

      // One that is complete has nothing to bring back.
      await req('POST', `/api/notes/${note.id}/reminder/complete`, dave);
      await req('POST', `/api/notes/${note.id}/trash`, dave);
      await req('POST', `/api/notes/${note.id}/restore`, dave);
      expect(daveTasks()).toHaveLength(0);

      // Nor has one that was over before OpenKeep noted when a reminder rang.
      const old = await createNote(dave, { title: 'Long ago' });
      const remindAt = new Date('2026-02-01T11:00:00.000Z');
      await t.db.insert(reminders).values({
        noteId: old.id,
        userId: daveId,
        remindAt,
        dtstart: remindAt,
        timezone: TZ,
        done: true,
      });
      await req('POST', `/api/notes/${old.id}/trash`, dave);
      await req('POST', `/api/notes/${old.id}/restore`, dave);
      expect(daveTasks()).toHaveLength(0);
    });

    it('takes along the tasks of notes merged into another', async () => {
      fake.tasks.clear();
      const [into, from] = [
        await createNote(dave, { title: 'Into' }),
        await createNote(dave, { title: 'From' }),
      ];
      await setReminder(dave, into.id, '2027-03-12T11:00:00.000Z');
      await setReminder(dave, from.id, '2027-03-13T11:00:00.000Z');
      const merged = await req('POST', '/api/notes/merge', dave, { noteIds: [into.id, from.id] });
      expect(merged.statusCode).toBe(200);
      expect(daveTasks()).toMatchObject([{ due: '2027-03-12T00:00:00.000Z' }]);
    });

    it('leaves the task to itself when only the note is to go', async () => {
      fake.tasks.clear();
      const note = await createNote(dave, { title: 'Only the note' });
      await setReminder(dave, note.id, '2027-03-12T11:00:00.000Z');
      const url = `/api/notes/${note.id}/reminder?keepTask=true`;
      expect((await req('DELETE', url, dave)).statusCode).toBe(204);
      await req('POST', `/api/notes/${note.id}/trash`, dave);
      await req('POST', `/api/notes/${note.id}/restore`, dave);
      expect(daveTasks()).toMatchObject([{ title: 'Only the note', status: 'needsAction' }]);

      // A new reminder is a task of its own.
      await setReminder(dave, note.id, '2027-03-20T11:00:00.000Z');
      expect(daveTasks()).toHaveLength(2);
    });

    it('takes the task of whoever leaves a note, or is taken off it', async () => {
      fake.tasks.clear();
      const share = async () => {
        const note = await createNote(alice, { title: 'Ours' });
        const added = await req('POST', `/api/notes/${note.id}/collaborators`, alice, {
          email: 'dave@example.com',
        });
        expect(added.statusCode).toBeLessThan(300);
        await setReminder(dave, note.id, '2027-03-12T11:00:00.000Z');
        expect(daveTasks()).toHaveLength(1);
        return `/api/notes/${note.id}/collaborators/${daveId}`;
      };
      expect((await req('DELETE', await share(), dave)).statusCode).toBe(204);
      expect(daveTasks()).toHaveLength(0);
      expect((await req('DELETE', await share(), alice)).statusCode).toBe(204);
      expect(daveTasks()).toHaveLength(0);
    });

    it('makes the task again when it was deleted in Google Tasks', async () => {
      fake.tasks.clear();
      const note = await createNote(dave, { title: 'Comeback' });
      await setReminder(dave, note.id, '2027-04-01T11:00:00.000Z');
      fake.tasks.clear();
      await setReminder(dave, note.id, '2027-04-02T11:00:00.000Z');
      expect(daveTasks().map((task) => task.title)).toEqual(['Comeback']);
    });

    it("keeps a protected note's words out of Google Tasks", async () => {
      fake.tasks.clear();
      const note = await createNote(dave, { title: 'Bank', bodyHtml: '<p>pin 1234</p>' });
      await req('POST', `/api/notes/${note.id}/lock`, dave);
      await req('POST', '/api/protection/lock', dave);
      await syncReminderTask({ db: t.db, config: t.config }, daveId, note.id);
      // No reminder yet: nothing. The reminder route answers 423 while the
      // note is locked, so the reminder is written straight to the table.
      expect(daveTasks()).toHaveLength(0);
      const at = new Date('2027-05-01T11:00:00Z');
      await t.db
        .insert(reminders)
        .values({ noteId: note.id, userId: daveId, remindAt: at, dtstart: at, timezone: TZ });
      await syncReminderTask({ db: t.db, config: t.config }, daveId, note.id);
      expect(daveTasks().map((task) => task.title)).toEqual(['Protected note']);
    });

    it('lets pg-boss retry when Google is down, without failing the reminder', async () => {
      const note = await createNote(dave, { title: 'Flaky' });
      fake.failNext(/tasks\/v1/, 503, {
        error: { code: 503, errors: [{ reason: 'backendError' }] },
      });
      // The route queues and moves on: the reminder is OpenKeep's own.
      expect((await setReminder(dave, note.id, '2027-06-01T11:00:00.000Z')).statusCode).toBe(200);
      fake.failNext(/tasks\/v1/, 503, {
        error: { code: 503, errors: [{ reason: 'backendError' }] },
      });
      await expect(
        syncReminderTask({ db: t.db, config: t.config }, daveId, note.id),
      ).rejects.toMatchObject({ code: 'google_unavailable' });
      // The retry lands.
      expect(await syncReminderTask({ db: t.db, config: t.config }, daveId, note.id)).toBe(
        'created',
      );
    });

    it("keeps each person's reminders in their own Google Tasks", async () => {
      const aliceNote = await createNote(alice, { title: 'Alice only' });
      await setReminder(alice, aliceNote.id, '2027-07-01T11:00:00.000Z');
      expect([...fake.tasks.values()].some((task) => task.title === 'Alice only')).toBe(false);
    });

    it('disconnecting revokes the grant at Google and stops the sync', async () => {
      const liveBefore = fake.liveRefreshTokens();
      const res = await req('POST', '/api/integrations/google/disconnect', dave);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        available: true,
        status: 'disconnected',
        docs: false,
        tasks: false,
        tasksSync: false,
      });
      expect(fake.grantedScopes('dave@example.com')).toEqual([]);
      expect(fake.liveRefreshTokens()).toBeLessThan(liveBefore);
      const row = await googleRow('dave@example.com');
      // The account stays (it may be a way to sign in); the grant does not.
      expect(row).toBeDefined();
      expect(row?.refreshToken).toBeNull();
      expect(row?.accessToken).toBeNull();
      expect(row?.scope).not.toContain(GOOGLE_SCOPES.tasks);

      fake.tasks.clear();
      const note = await createNote(dave, { title: 'After' });
      await setReminder(dave, note.id, '2027-08-01T11:00:00.000Z');
      expect(daveTasks()).toHaveLength(0);
      expect((await copy(dave, note.id)).json()).toMatchObject({ code: 'google_not_connected' });
    });
  });
});
