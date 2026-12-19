import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Attachment, DrawingData, FullNote, StorageUsage } from '@openkeep/shared';
import { ZipArchive } from 'archiver';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createJob, runTakeoutImport } from '../../src/modules/import-export/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const MB = 1024 * 1024;

/** A text attachment of exactly n bytes: no signature to fake, just UTF-8. */
const textOf = (n: number) => Buffer.alloc(n, 'a');

function multipartBody(fileBuf: Buffer, filename: string, contentType: string) {
  const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, fileBuf, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('storage quota', () => {
  let t: TestApp;
  let cookie: string;
  let noteId: string;

  beforeAll(async () => {
    t = await createTestApp({ USER_STORAGE_QUOTA_MB: '1' });
    cookie = await t.signUp('quota@example.com', 'Quota');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'Files' },
    });
    noteId = (res.json() as FullNote).id;
  });
  afterAll(async () => {
    await t.close();
  });

  const uploadFile = async (buf: Buffer, as = cookie, target = noteId) => {
    const { payload, headers } = multipartBody(buf, 'notes.txt', 'text/plain');
    return t.app.inject({
      method: 'POST',
      url: `/api/notes/${target}/files`,
      headers: { ...headers, cookie: as },
      payload,
    });
  };

  const usage = async (as = cookie) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/storage', headers: { cookie: as } })
    ).json() as StorageUsage;

  it('reports usage against the instance ceiling', async () => {
    expect(await usage()).toEqual({ usedBytes: 0, quotaBytes: MB });

    expect((await uploadFile(textOf(600_000))).statusCode).toBe(201);

    expect(await usage()).toEqual({ usedBytes: 600_000, quotaBytes: MB });
  });

  it('refuses the upload that would cross it, with its own code', async () => {
    const res = await uploadFile(textOf(600_000));
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('storage_quota_exceeded');
    // Nothing was written: a refusal is not a partial upload.
    expect((await usage()).usedBytes).toBe(600_000);
  });

  it('lets the account in again once it frees space', async () => {
    const note = (
      await t.app.inject({ method: 'GET', url: `/api/notes/${noteId}`, headers: { cookie } })
    ).json() as FullNote;
    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${note.attachments[0]!.id}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);
    expect((await usage()).usedBytes).toBe(0);
    expect((await uploadFile(textOf(600_000))).statusCode).toBe(201);
  });

  it("charges a collaborator's upload to the note's owner", async () => {
    const guestCookie = await t.signUp('guest@example.com', 'Guest');
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      headers: { cookie },
      payload: { email: 'guest@example.com' },
    });
    expect(invite.statusCode).toBe(201);

    // The guest's own tab is empty, but the note's owner is nearly full.
    expect((await usage(guestCookie)).usedBytes).toBe(0);
    const res = await uploadFile(textOf(600_000), guestCookie);
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('storage_quota_exceeded');

    // On a note of their own the same bytes go through.
    const own = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: guestCookie },
        payload: { title: 'Mine' },
      })
    ).json() as FullNote;
    expect((await uploadFile(textOf(600_000), guestCookie, own.id)).statusCode).toBe(201);
  });

  it('counts a copy as new bytes', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/copy`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('storage_quota_exceeded');
  });

  it('counts what the trash still holds', async () => {
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/trash`,
      headers: { cookie },
    });
    expect((await usage()).usedBytes).toBe(600_000);
  });
});

describe('storage quota — unset', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
  });

  it('is no ceiling at all', async () => {
    const cookie = await t.signUp('nolimit@example.com', 'No limit');
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload: { title: 'Files' },
      })
    ).json() as FullNote;

    const { payload, headers } = multipartBody(textOf(2 * MB), 'big.txt', 'text/plain');
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/files`,
      headers: { ...headers, cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);

    const usage = (
      await t.app.inject({ method: 'GET', url: '/api/storage', headers: { cookie } })
    ).json() as StorageUsage;
    expect(usage).toEqual({ usedBytes: 2 * MB, quotaBytes: null });
  });
});

/** Pixels nobody can compress: a PNG whose size is close to side * side * 3. */
const noisePng = (side: number) =>
  sharp(randomBytes(side * side * 3), { raw: { width: side, height: side, channels: 3 } })
    .png()
    .toBuffer();
const flatPng = () =>
  sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 5, g: 5, b: 5 } } })
    .png()
    .toBuffer();

/** A browser recording's head, as MediaRecorder frames it (see attachments.test.ts). */
const webm = (size: number) =>
  Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('\x42\x86\x81\x01webm'),
    Buffer.from('A_OPUS'),
    Buffer.alloc(size),
  ]);

function drawingMultipart(fileBuf: Buffer) {
  const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
  const body: DrawingData = {
    version: 1,
    width: 800,
    height: 600,
    background: 'none',
    strokes: [],
  };
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="drawing"\r\n\r\n${JSON.stringify(body)}\r\n`,
    ),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="drawing.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    fileBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

describe('storage quota — every way in', () => {
  let t: TestApp;
  let n = 0;

  beforeAll(async () => {
    t = await createTestApp({ USER_STORAGE_QUOTA_MB: '1' });
  });
  afterAll(async () => {
    await t.close();
  });

  /** A fresh account with one note, so each test starts from an empty ledger. */
  const account = async () => {
    const cookie = await t.signUp(`quota-way-${n++}@example.com`, 'Way');
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload: { title: 'Host' },
      })
    ).json() as FullNote;
    return { cookie, noteId: note.id };
  };
  const post = (cookie: string, url: string, mp: { payload: Buffer; headers: object }) =>
    t.app.inject({ method: 'POST', url, headers: { ...mp.headers, cookie }, payload: mp.payload });
  const usage = async (cookie: string) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/storage', headers: { cookie } })
    ).json() as StorageUsage;
  const fillTo = async (cookie: string, noteId: string, leaveFree: number) => {
    const used = (await usage(cookie)).usedBytes;
    const bytes = MB - used - leaveFree;
    expect(
      (
        await post(
          cookie,
          `/api/notes/${noteId}/files`,
          multipartBody(textOf(bytes), 'fill.txt', 'text/plain'),
        )
      ).statusCode,
    ).toBe(201);
    expect((await usage(cookie)).usedBytes).toBe(MB - leaveFree);
  };
  const refused = (res: { statusCode: number; json: () => { code?: string } }) => {
    expect(res.statusCode).toBe(413);
    expect(res.json().code).toBe('storage_quota_exceeded');
  };

  it('refuses an image that does not fit, and writes nothing', async () => {
    const { cookie, noteId } = await account();
    await fillTo(cookie, noteId, 40_000);
    const res = await post(
      cookie,
      `/api/notes/${noteId}/attachments`,
      multipartBody(await noisePng(200), 'photo.png', 'image/png'),
    );
    refused(res);
    expect((await usage(cookie)).usedBytes).toBe(MB - 40_000);
  });

  it('refuses a recording that does not fit', async () => {
    const { cookie, noteId } = await account();
    await fillTo(cookie, noteId, 40_000);
    const res = await post(
      cookie,
      `/api/notes/${noteId}/audio`,
      multipartBody(webm(60_000), 'recording.webm', 'audio/webm'),
    );
    refused(res);
    // Control: one that fits goes in, so the refusal above was the ceiling and not the format.
    const small = await post(
      cookie,
      `/api/notes/${noteId}/audio`,
      multipartBody(webm(1_000), 'recording.webm', 'audio/webm'),
    );
    expect(small.statusCode, small.body).toBe(201);
  });

  it('refuses a new drawing that does not fit', async () => {
    const { cookie, noteId } = await account();
    await fillTo(cookie, noteId, 40_000);
    refused(
      await post(cookie, `/api/notes/${noteId}/drawings`, drawingMultipart(await noisePng(200))),
    );
    const ok = await post(
      cookie,
      `/api/notes/${noteId}/drawings`,
      drawingMultipart(await flatPng()),
    );
    expect(ok.statusCode, ok.body).toBe(201);
  });

  it('lets a drawing be redrawn smaller at the ceiling, and refuses one that grows past it', async () => {
    const { cookie, noteId } = await account();
    const created = await post(
      cookie,
      `/api/notes/${noteId}/drawings`,
      drawingMultipart(await noisePng(300)),
    );
    expect(created.statusCode, created.body).toBe(201);
    const drawing = created.json() as Attachment;
    const stored = (await usage(cookie)).usedBytes;
    expect(stored).toBeGreaterThan(200_000);

    await fillTo(cookie, noteId, 50_000);
    const replace = (png: Buffer) => {
      const mp = drawingMultipart(png);
      return t.app.inject({
        method: 'PUT',
        url: `/api/attachments/${drawing.id}/drawing`,
        headers: { ...mp.headers, cookie },
        payload: mp.payload,
      });
    };

    // Bigger by far more than the 50 kB of room left: refused, old drawing untouched.
    refused(await replace(await noisePng(420)));
    expect((await usage(cookie)).usedBytes).toBe(MB - 50_000);

    // Smaller always fits — even with the account at its ceiling — and frees the difference.
    const shrunk = await replace(await flatPng());
    expect(shrunk.statusCode, shrunk.body).toBe(200);
    expect((await usage(cookie)).usedBytes).toBeLessThan(MB - 50_000 - 100_000);
  });

  // The promise is "a replacement pays only for what it adds". What it adds is
  // measured on the stored bytes (the ledger's unit), not on the PNG as it
  // arrived: an uncompressed upload that is re-encoded smaller must not be
  // billed for the size it had on the wire.
  it('bills a redraw by the bytes it stores, not by the PNG it arrived as', async () => {
    const { cookie, noteId } = await account();
    const bulky = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 30, g: 60, b: 90 } },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(bulky.length).toBeGreaterThan(400_000);

    const created = await post(cookie, `/api/notes/${noteId}/drawings`, drawingMultipart(bulky));
    expect(created.statusCode, created.body).toBe(201);
    const drawing = created.json() as Attachment;
    const stored = (await usage(cookie)).usedBytes;
    // Re-encoded on the way in: the ledger holds far less than the upload was.
    expect(stored).toBeLessThan(bulky.length / 2);

    await fillTo(cookie, noteId, 0);
    const mp = drawingMultipart(bulky);
    const again = await t.app.inject({
      method: 'PUT',
      url: `/api/attachments/${drawing.id}/drawing`,
      headers: { ...mp.headers, cookie },
      payload: mp.payload,
    });
    // Same stored size as before: it adds nothing, so it fits an account that is exactly full.
    expect(again.statusCode, again.body).toBe(200);
    expect((await usage(cookie)).usedBytes).toBe(MB);
  });

  it('accepts exactly the last byte and refuses the next one', async () => {
    const { cookie, noteId } = await account();
    const exact = await post(
      cookie,
      `/api/notes/${noteId}/files`,
      multipartBody(textOf(MB), 'exact.txt', 'text/plain'),
    );
    expect(exact.statusCode, exact.body).toBe(201);
    expect(await usage(cookie)).toEqual({ usedBytes: MB, quotaBytes: MB });
    refused(
      await post(
        cookie,
        `/api/notes/${noteId}/files`,
        multipartBody(textOf(1), 'one-more.txt', 'text/plain'),
      ),
    );
    // And a boundary that is reached by two uploads, not one.
    const two = await account();
    await fillTo(two.cookie, two.noteId, 100);
    const last = await post(
      two.cookie,
      `/api/notes/${two.noteId}/files`,
      multipartBody(textOf(100), 'last.txt', 'text/plain'),
    );
    expect(last.statusCode, last.body).toBe(201);
    expect((await usage(two.cookie)).usedBytes).toBe(MB);
  });

  it('refuses a merge whose copied attachments would not fit, and merges nothing', async () => {
    const { cookie, noteId: target } = await account();
    const heavy = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload: { title: 'Heavy source' },
      })
    ).json() as FullNote;
    expect(
      (
        await post(
          cookie,
          `/api/notes/${heavy.id}/files`,
          multipartBody(textOf(600_000), 'a.txt', 'text/plain'),
        )
      ).statusCode,
    ).toBe(201);

    const merge = await t.app.inject({
      method: 'POST',
      url: '/api/notes/merge',
      headers: { cookie },
      payload: { noteIds: [target, heavy.id] },
    });
    refused(merge);
    // The source was not folded away, and nothing was copied.
    const after = (
      await t.app.inject({ method: 'GET', url: `/api/notes/${heavy.id}`, headers: { cookie } })
    ).json() as FullNote;
    expect(after.trashedAt).toBeNull();
    expect((await usage(cookie)).usedBytes).toBe(600_000);

    // Control: with room for the copy the same merge goes through.
    const roomy = await account();
    const light = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: roomy.cookie },
        payload: { title: 'Light source' },
      })
    ).json() as FullNote;
    expect(
      (
        await post(
          roomy.cookie,
          `/api/notes/${light.id}/files`,
          multipartBody(textOf(300_000), 'b.txt', 'text/plain'),
        )
      ).statusCode,
    ).toBe(201);
    const ok = await t.app.inject({
      method: 'POST',
      url: '/api/notes/merge',
      headers: { cookie: roomy.cookie },
      payload: { noteIds: [roomy.noteId, light.id] },
    });
    expect(ok.statusCode, ok.body).toBeLessThan(300);
    expect((await usage(roomy.cookie)).usedBytes).toBe(600_000);
  });
});

describe('storage quota — importing', () => {
  let t: TestApp;
  let dir: string;
  let n = 0;

  beforeAll(async () => {
    t = await createTestApp();
    dir = path.join(process.env.TMPDIR ?? '/tmp', `openkeep-quota-takeout-${Date.now()}`);
    await fsp.mkdir(dir, { recursive: true });
  });
  afterAll(async () => {
    await t.close();
    await fsp.rm(dir, { recursive: true, force: true });
  });

  /** A Takeout with a plain note and a note carrying one incompressible photo. */
  const takeout = async (): Promise<Buffer> => {
    const target = path.join(dir, `takeout-${n++}.zip`);
    const out = fs.createWriteStream(target);
    const archive = new ZipArchive({ zlib: { level: 1 } });
    archive.pipe(out);
    archive.append(JSON.stringify({ title: 'Plain', textContent: 'just words' }), {
      name: 'Takeout/Keep/plain.json',
    });
    archive.append(
      JSON.stringify({
        title: 'With photo',
        textContent: 'pic',
        attachments: [{ filePath: 'big.png', mimetype: 'image/png' }],
      }),
      { name: 'Takeout/Keep/photo.json' },
    );
    archive.append(await noisePng(300), { name: 'Takeout/Keep/big.png' });
    await archive.finalize();
    await new Promise<void>((r) => out.once('close', () => r()));
    return fs.readFileSync(target);
  };

  const runImport = async (email: string, quotaBytes: number | null) => {
    const cookie = await t.signUp(email, 'Importer');
    const session = await t.app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie },
    });
    const userId = session.json().user.id as string;
    const key = t.storage.newKey('zip');
    await t.storage.write('exports', key, await takeout());
    const job = await createJob(t.db, userId, 'import', key);
    await runTakeoutImport(t.db, t.storage, job.id, { quotaBytes });
    const status = (
      await t.app.inject({ method: 'GET', url: `/api/jobs/${job.id}`, headers: { cookie } })
    ).json() as { status: string; summary: string };
    const notes = (
      await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } })
    ).json() as FullNote[];
    return { status, notes };
  };

  it('under a tight quota the notes arrive and the photo that does not fit is skipped', async () => {
    const { status, notes } = await runImport('quota-import-tight@example.com', 100_000);
    expect(status.status).toBe('done');
    expect(JSON.parse(status.summary)).toMatchObject({ imported: 2, skipped: 0 });
    expect(notes.map((x) => x.title).sort()).toEqual(['Plain', 'With photo']);
    expect(notes.find((x) => x.title === 'With photo')?.attachments).toHaveLength(0);
  });

  it('with room for it, the same archive brings the photo too', async () => {
    const { status, notes } = await runImport('quota-import-roomy@example.com', 5 * MB);
    expect(status.status).toBe('done');
    expect(notes.find((x) => x.title === 'With photo')?.attachments).toHaveLength(1);
  });
});
