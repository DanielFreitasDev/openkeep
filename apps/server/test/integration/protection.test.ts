import type { Attachment, FullNote } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import yauzl from 'yauzl';
import { userJobs } from '../../src/db/schema/jobs.js';
import { REVEAL_TTL_MS, resetProtectionState } from '../../src/lib/note-protection.js';
import { runExport } from '../../src/modules/import-export/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * Protected notes. The promise is narrow and worth stating exactly: the
 * content does not leave the server until this session retypes a credential.
 * So the tests are mostly about the ways content could get out anyway — the
 * list, the single read, the search, the attachment bytes, the public link,
 * an API token — and about the fact that everything else keeps working: the
 * card is still on the board, still coloured, still where it was dragged.
 *
 * It is not encryption, and nothing here pretends otherwise: the export, which
 * is a backup rather than a view, still carries the words.
 */
describe('protected notes', () => {
  let t: TestApp;
  let cookie: string;
  const PASSWORD = 'password-123';

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('lock@example.com', 'Locksmith', PASSWORD);
  });
  afterAll(async () => {
    await t.close();
  });
  // A reveal outlives the request that earned it, so each test starts back
  // behind the curtain — otherwise the previous one's password is still open.
  beforeEach(async () => {
    await t.app.inject({ method: 'POST', url: '/api/protection/lock', headers: { cookie } });
  });

  const req = (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    payload?: unknown,
    as: string = cookie,
  ) =>
    t.app.inject({
      method,
      url,
      headers: { cookie: as },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  const create = async (body: Record<string, unknown> = {}, as: string = cookie) => {
    const res = await req('POST', '/api/notes', body, as);
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const lock = async (id: string, as: string = cookie) =>
    req('POST', `/api/notes/${id}/lock`, undefined, as);
  const reveal = async (payload: unknown = { password: PASSWORD }, as: string = cookie) =>
    req('POST', '/api/protection/unlock', payload, as);

  const list = async (as: string = cookie) => {
    const res = await req('GET', '/api/notes', undefined, as);
    expect(res.statusCode).toBe(200);
    return res.json() as FullNote[];
  };

  const find = async (id: string, as: string = cookie) => (await list(as)).find((n) => n.id === id);

  it('hides the words but keeps the card', async () => {
    const note = await create({ title: 'Bank', bodyHtml: '<p>4111 1111 1111 1111</p>' });
    await req('PATCH', `/api/notes/${note.id}/state`, { color: 'mint', pinned: true });
    const shown = await find(note.id);

    expect((await lock(note.id)).json()).toEqual({ id: note.id, locked: true });

    const hidden = await find(note.id);
    expect(hidden).toMatchObject({
      locked: true,
      title: '',
      bodyHtml: '',
      hasLinks: false,
      items: [],
      attachments: [],
      // Everything the board draws the card WITH survives — it has to, or a
      // protected note would also lose its place, its colour and its pin.
      color: 'mint',
      pinned: true,
    });
    expect(hidden?.position).toBe(shown?.position);

    // The single read answers with the same redacted card rather than 423:
    // a `?note=` deep link has to know to ask for the password.
    const single = await req('GET', `/api/notes/${note.id}`);
    expect(single.statusCode).toBe(200);
    expect(single.json()).toMatchObject({ locked: true, title: '' });
  });

  it('refuses every route that would read or write the content', async () => {
    const note = await create({ title: 'Diary', bodyHtml: '<p>secret</p>' });
    const label = await req('POST', '/api/labels', { name: 'private' });
    expect(label.statusCode).toBe(201);
    await lock(note.id);

    const refused = [
      await req('PATCH', `/api/notes/${note.id}`, { title: 'Renamed' }),
      await req('POST', `/api/notes/${note.id}/copy`),
      await req('POST', `/api/notes/${note.id}/convert`, { to: 'list' }),
      await req('GET', `/api/notes/${note.id}/versions`),
      await req('POST', `/api/notes/${note.id}/trash`),
      await req('POST', `/api/notes/${note.id}/items`, { text: 'milk' }),
      await req('PUT', `/api/notes/${note.id}/labels/${label.json().id as string}`),
    ];
    for (const res of refused) {
      expect(res.statusCode).toBe(423);
      expect(res.json().code).toBe('note_locked');
    }

    // The title never moved: a refused PATCH is a refused PATCH.
    await reveal();
    expect((await req('GET', `/api/notes/${note.id}`)).json().title).toBe('Diary');
  });

  it('takes the note out of search entirely, not merely blank', async () => {
    const note = await create({ title: 'Passport number', bodyHtml: '<p>Zanzibar</p>' });
    const hits = async (q: string) => {
      const res = await req('GET', `/api/search?q=${encodeURIComponent(q)}`);
      expect(res.statusCode).toBe(200);
      return (res.json() as FullNote[]).map((n) => n.id);
    };
    expect(await hits('zanzibar')).toContain(note.id);

    await lock(note.id);
    // Not "found but empty": an empty hit still answers the question the lock
    // exists to refuse — whether a note about Zanzibar exists at all.
    expect(await hits('zanzibar')).not.toContain(note.id);
    expect(await hits('passport')).not.toContain(note.id);

    await reveal();
    expect(await hits('zanzibar')).toContain(note.id);
  });

  it('opens for the password, for a PIN once set, and for nothing else', async () => {
    const note = await create({ title: 'Vault' });
    await lock(note.id);

    expect((await reveal({ password: 'not-my-password' })).statusCode).toBe(401);
    expect((await find(note.id))?.title).toBe('');

    expect((await reveal()).statusCode).toBe(200);
    expect((await find(note.id))?.title).toBe('Vault');

    // A PIN is a shortcut for the password, so the password is what installs it.
    expect((await req('PUT', '/api/protection/pin', { pin: '2468' })).statusCode).toBe(400);
    expect(
      (await req('PUT', '/api/protection/pin', { password: 'wrong', pin: '2468' })).statusCode,
    ).toBe(401);
    expect(
      (await req('PUT', '/api/protection/pin', { password: PASSWORD, pin: '2468' })).statusCode,
    ).toBe(204);

    const status = (await req('GET', '/api/protection')).json();
    expect(status).toMatchObject({ pinSet: true, hasPassword: true });
    expect(Date.parse(status.unlockedUntil)).toBeGreaterThan(Date.now());
    expect(Date.parse(status.unlockedUntil)).toBeLessThanOrEqual(Date.now() + REVEAL_TTL_MS);

    // "Lock now" — the curtain falls without waiting out the window.
    expect((await req('POST', '/api/protection/lock')).statusCode).toBe(204);
    expect((await req('GET', '/api/protection')).json().unlockedUntil).toBeNull();
    expect((await find(note.id))?.title).toBe('');

    expect((await reveal({ pin: '1357' })).statusCode).toBe(401);
    expect((await reveal({ pin: '2468' })).statusCode).toBe(200);
    expect((await find(note.id))?.title).toBe('Vault');
  });

  it('unprotecting needs the reveal; protecting never does', async () => {
    const note = await create({ title: 'Keys' });
    expect((await lock(note.id)).statusCode).toBe(200);

    // Still locked out of it, so the flag cannot be flipped back from here.
    expect((await req('POST', `/api/notes/${note.id}/unlock`)).statusCode).toBe(423);
    await reveal();
    expect((await req('POST', `/api/notes/${note.id}/unlock`)).json()).toEqual({
      id: note.id,
      locked: false,
    });
    expect((await find(note.id))?.locked).toBe(false);
  });

  it('is per person, not per note: a collaborator sees their own copy', async () => {
    const other = await t.signUp('lock-friend@example.com', 'Friend');
    const note = await create({ title: 'Shared plans', bodyHtml: '<p>surprise party</p>' });
    const invite = await req('POST', `/api/notes/${note.id}/collaborators`, {
      email: 'lock-friend@example.com',
      role: 'collaborator',
    });
    expect(invite.statusCode).toBe(201);

    await lock(note.id);

    // Mine is behind the curtain; theirs never moved.
    expect((await find(note.id))?.title).toBe('');
    expect((await find(note.id, other))?.title).toBe('Shared plans');
    expect((await find(note.id, other))?.locked).toBe(false);

    // And their edits still land — they simply stop being announced to me,
    // since I could not be shown them anyway.
    const edit = await req('PATCH', `/api/notes/${note.id}`, { title: 'Shared plans v2' }, other);
    expect(edit.statusCode).toBe(200);
    expect((await find(note.id))?.title).toBe('');
    await reveal();
    expect((await find(note.id))?.title).toBe('Shared plans v2');
  });

  it('darkens the note’s public link', async () => {
    const note = await create({ title: 'Draft post' });
    const link = await req('POST', `/api/notes/${note.id}/share-link`, {});
    expect(link.statusCode).toBe(201);
    const token = (link.json().url as string).split('/s/')[1];
    const publicRead = () =>
      t.app.inject({ method: 'GET', url: `/api/public/notes/${token}` }).then((r) => r.statusCode);
    expect(await publicRead()).toBe(200);

    await lock(note.id);
    // A protected note the whole internet can still read is not protected.
    // Reversible like trashing: unprotecting revives the link.
    expect(await publicRead()).toBe(404);
    await reveal();
    await req('POST', `/api/notes/${note.id}/unlock`);
    expect(await publicRead()).toBe(200);
  });

  it('keeps the attachment bytes behind the lock until this session reveals', async () => {
    const note = await create({ title: 'Scans' });
    const png = await sharp({
      create: { width: 32, height: 24, channels: 3, background: { r: 7, g: 7, b: 7 } },
    })
      .png()
      .toBuffer();
    const boundary = '----okprotectionboundary';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="scan.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const uploaded = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(uploaded.statusCode).toBe(201);
    const att = uploaded.json() as Attachment;
    expect(att.hasThumb).toBe(true);

    const bytes = (variant: 'file' | 'thumb') =>
      req('GET', `/api/attachments/${att.id}/${variant}`);
    expect((await bytes('file')).statusCode).toBe(200);
    expect((await bytes('thumb')).statusCode).toBe(200);

    await lock(note.id);
    // An <img> tag is as good a way to read a note as the list is.
    for (const variant of ['file', 'thumb'] as const) {
      const res = await bytes(variant);
      expect({ variant, status: res.statusCode, code: res.json().code }).toEqual({
        variant,
        status: 423,
        code: 'note_locked',
      });
    }

    await reveal();
    for (const variant of ['file', 'thumb'] as const) {
      const res = await bytes(variant);
      expect({ variant, status: res.statusCode }).toEqual({ variant, status: 200 });
      expect(res.rawPayload.length).toBeGreaterThan(0);
    }
  });

  it('puts a protected note in the export zip in the clear, flagged locked', async () => {
    const note = await create({
      title: 'Clear title in the backup',
      bodyHtml: '<p>backup body</p>',
    });
    await lock(note.id);
    // Sanity: this session cannot read it, so the zip is not borrowing a reveal.
    expect((await find(note.id))?.title).toBe('');

    const start = await req('POST', '/api/export');
    expect(start.statusCode).toBe(202);
    const { jobId } = start.json() as { jobId: string };
    await runExport(t.db, t.storage, jobId);
    const [job] = await t.db.select().from(userJobs).where(eq(userJobs.id, jobId));
    expect(job?.status).toBe('done');

    const json = await new Promise<string>((resolve, reject) => {
      yauzl.open(t.storage.scratchPath(job!.fileKey!), { lazyEntries: true }, (err, zip) => {
        if (err || !zip) return reject(err);
        let found = false;
        zip.on('entry', (entry) => {
          if (entry.fileName !== 'notes.json') return zip.readEntry();
          found = true;
          zip.openReadStream(entry, (streamErr, stream) => {
            if (streamErr || !stream) return reject(streamErr);
            const chunks: Buffer[] = [];
            stream.on('data', (c: Buffer) => chunks.push(c));
            stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          });
        });
        zip.on('end', () => {
          if (!found) reject(new Error('no notes.json in the export'));
        });
        zip.readEntry();
      });
    });
    const exported = (JSON.parse(json) as FullNote[]).find((n) => n.id === note.id);
    expect(exported).toMatchObject({
      locked: true,
      title: 'Clear title in the backup',
    });
    expect(exported?.bodyHtml).toContain('backup body');
  });

  it('stays hidden from an API token, which cannot retype anything', async () => {
    const note = await create({ title: 'Personal' });
    const tok = await req('POST', '/api/tokens', { name: 'agent' });
    expect(tok.statusCode).toBe(201);
    const bearer = { authorization: `Bearer ${tok.json().token as string}` };

    await reveal();
    await lock(note.id);

    // This session can see it; the token never will — there is no way to ask
    // a token for a password, so protected notes are invisible to agents.
    expect((await find(note.id))?.title).toBe('Personal');
    const viaToken = await t.app.inject({ method: 'GET', url: '/api/notes', headers: bearer });
    expect((viaToken.json() as FullNote[]).find((n) => n.id === note.id)).toMatchObject({
      locked: true,
      title: '',
    });
    expect(
      (
        await t.app.inject({
          method: 'POST',
          url: '/api/protection/unlock',
          headers: bearer,
          payload: { password: PASSWORD },
        })
      ).statusCode,
    ).toBe(403);
  });
});

/**
 * The credential's own defences. They get their own app and a clean slate each
 * time: the reveal and the failure counters live in process memory, and the
 * unlock route also has a per-IP budget that the tests above already draw on.
 */
describe('protected notes: the reveal window and the guess throttle', () => {
  let t: TestApp;
  let cookie: string;
  let addressSeq = 0;
  const PASSWORD = 'password-123';
  const EMAIL = 'lock-window@example.com';
  /** /api/auth POSTs are limited per client; each sign-in gets its own address. */
  const nextAddress = () => `10.92.0.${++addressSeq}`;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp(EMAIL, 'Windowed', PASSWORD);
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => {
    resetProtectionState();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const req = (method: 'GET' | 'POST', url: string, payload?: unknown, as: string = cookie) =>
    t.app.inject({
      method,
      url,
      headers: { cookie: as },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });

  const lockedNote = async (title: string) => {
    const created = await req('POST', '/api/notes', { title });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as FullNote).id;
    expect((await req('POST', `/api/notes/${id}/lock`)).statusCode).toBe(200);
    return id;
  };

  const titleOf = async (id: string, as: string = cookie) => {
    const res = await req('GET', `/api/notes/${id}`, undefined, as);
    expect(res.statusCode).toBe(200);
    return (res.json() as FullNote).title;
  };

  it('closes the reveal once REVEAL_TTL_MS has passed', async () => {
    const id = await lockedNote('Expiring reveal');
    // Only the clock is faked: timers and I/O callbacks keep running.
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();

    const unlocked = await req('POST', '/api/protection/unlock', { password: PASSWORD });
    expect(unlocked.statusCode).toBe(200);
    expect(await titleOf(id)).toBe('Expiring reveal');

    // One second before the window ends it is still open…
    vi.setSystemTime(start + REVEAL_TTL_MS - 1000);
    expect(await titleOf(id)).toBe('Expiring reveal');
    expect((await req('GET', '/api/protection')).json().unlockedUntil).not.toBeNull();

    // …and one second after, the curtain is back, with no "lock now" pressed.
    vi.setSystemTime(start + REVEAL_TTL_MS + 1000);
    expect(await titleOf(id)).toBe('');
    expect((await req('GET', '/api/protection')).json().unlockedUntil).toBeNull();
    const refused = await req('POST', `/api/notes/${id}/copy`);
    expect(refused.statusCode).toBe(423);
  });

  it('keeps the reveal to the session that earned it', async () => {
    const id = await lockedNote('Phone and laptop');
    const second = await t.app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      remoteAddress: nextAddress(),
      payload: { email: EMAIL, password: PASSWORD },
    });
    expect(second.statusCode).toBe(200);
    const laptop = second.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    expect(laptop).not.toBe(cookie);

    expect((await req('POST', '/api/protection/unlock', { password: PASSWORD })).statusCode).toBe(
      200,
    );
    expect(await titleOf(id)).toBe('Phone and laptop');

    // Same account, other session: still behind the curtain.
    expect(await titleOf(id, laptop)).toBe('');
    expect(
      (await req('GET', '/api/protection', undefined, laptop)).json().unlockedUntil,
    ).toBeNull();
    expect((await req('POST', `/api/notes/${id}/copy`, undefined, laptop)).statusCode).toBe(423);

    // Revealing there does not depend on the first, and locking one leaves the other open.
    expect(
      (await req('POST', '/api/protection/unlock', { password: PASSWORD }, laptop)).statusCode,
    ).toBe(200);
    expect(await titleOf(id, laptop)).toBe('Phone and laptop');
    expect((await req('POST', '/api/protection/lock')).statusCode).toBe(204);
    expect(await titleOf(id)).toBe('');
    expect(await titleOf(id, laptop)).toBe('Phone and laptop');
  });

  it('refuses the sixth attempt after five wrong ones, even with the right password', async () => {
    const id = await lockedNote('Brute force target');
    for (let i = 1; i <= 5; i++) {
      const wrong = await req('POST', '/api/protection/unlock', { password: `wrong-${i}` });
      expect({ attempt: i, status: wrong.statusCode }).toEqual({ attempt: i, status: 401 });
    }

    const sixth = await req('POST', '/api/protection/unlock', { password: PASSWORD });
    // A throttle is a 429 with Retry-After, like every other rate limit, and
    // the detail the unlock dialog shows says how long to wait.
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json().code).toBe('rate_limited');
    const wait = Number(sixth.headers['retry-after']);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(5 * 60);
    expect(sixth.json().detail).toBe(`Wait ${wait} seconds before trying again.`);
    expect(await titleOf(id)).toBe('');
    expect((await req('GET', '/api/protection')).json().unlockedUntil).toBeNull();
  });

  it('lets the right password in again once the failure window has passed', async () => {
    const id = await lockedNote('Back after the wait');
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    for (let i = 0; i < 5; i++) {
      await req('POST', '/api/protection/unlock', { password: `nope-${i}` });
    }
    expect((await req('POST', '/api/protection/unlock', { password: PASSWORD })).statusCode).toBe(
      429,
    );

    vi.setSystemTime(start + 5 * 60 * 1000 + 1000);
    expect((await req('POST', '/api/protection/unlock', { password: PASSWORD })).statusCode).toBe(
      200,
    );
    expect(await titleOf(id)).toBe('Back after the wait');
  });
});
