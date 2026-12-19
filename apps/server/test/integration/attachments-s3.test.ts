import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Attachment, DrawingData, FullNote, PublicNote, ShareLink } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';
import { attachments } from '../../src/db/schema/attachments.js';
import { userJobs } from '../../src/db/schema/jobs.js';
import type { S3Storage } from '../../src/lib/storage-s3.js';
import { runScheduledBackup } from '../../src/modules/backup/service.js';
import { reconcileStorage, runExport } from '../../src/modules/import-export/service.js';
import { collect } from '../helpers.js';
import { type S3TestServer, s3Env, startS3Server } from '../s3-server.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * The whole server on the S3 driver, against a real S3-compatible server: every route
 * that reads or writes attachment bytes, and the jobs that delete or reconcile them.
 * (The rest of the integration suite runs on the disk driver; OPENKEEP_TEST_STORAGE=s3
 * runs all of it on S3 too.)
 */
async function png(width = 64, height = 48, shade = 200) {
  return sharp({
    create: { width, height, channels: 3, background: { r: shade, g: 100, b: 100 } },
  })
    .png()
    .toBuffer();
}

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

function drawingMultipart(fileBuf: Buffer, body: unknown) {
  const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="drawing"\r\n\r\n${JSON.stringify(body)}\r\n`,
    ),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="d.png"\r\nContent-Type: image/png\r\n\r\n`,
    ),
    fileBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

const sha = (buf: Buffer | Uint8Array) => createHash('sha256').update(buf).digest('hex');

describe('attachments on the S3 driver', () => {
  let server: S3TestServer;
  let t: TestApp;
  let s3: S3Storage;
  let owner: string;
  let stranger: string;
  let noteId: string;

  beforeAll(async () => {
    server = await startS3Server();
    const bucket = await server.newBucket('openkeep-test/');
    // The server is the S3 driver for real: the bucket, not STORAGE_DIR, holds the bytes.
    t = await createTestApp(s3Env(bucket));
    expect(t.storage.driver).toBe('s3');
    s3 = t.storage as S3Storage;
    owner = await t.signUp('s3-owner@example.com', 'Owner');
    stranger = await t.signUp('s3-stranger@example.com', 'Stranger');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: owner },
      payload: { title: 'On a bucket' },
    });
    noteId = (res.json() as FullNote).id;
  }, 300_000);

  afterAll(async () => {
    await t.close();
    await server.stop();
  });

  const upload = async (buf: Buffer, target = noteId, as = owner) => {
    const { payload, headers } = multipartBody(buf, 'x.png', 'image/png');
    return t.app.inject({
      method: 'POST',
      url: `/api/notes/${target}/attachments`,
      headers: { ...headers, cookie: as },
      payload,
    });
  };
  const rowOf = async (id: string) => {
    const [row] = await t.db.select().from(attachments).where(eq(attachments.id, id));
    return row!;
  };

  it('stores an upload and its thumbnail in the bucket, not on the disk', async () => {
    const res = await upload(await png());
    expect(res.statusCode).toBe(201);
    const att = res.json() as Attachment;
    const row = await rowOf(att.id);

    expect(await s3.exists('attachments', row.storageKey)).toBe(true);
    expect(await s3.exists('thumbs', row.thumbKey!)).toBe(true);
    // Nothing landed under STORAGE_DIR (only the scratch folder exists there).
    const onDisk = await fsp.readdir(path.join(t.config.storageDirAbs, 'attachments'));
    expect(onDisk).toEqual([]);
  });

  it('streams the bytes back with the headers disk would send, plus the length', async () => {
    const original = await png(80, 60, 33);
    const att = (await upload(original)).json() as Attachment;
    const file = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${att.id}/file?v=${encodeURIComponent(att.updatedAt)}`,
      headers: { cookie: owner },
    });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Number(file.headers['content-length'])).toBe(file.rawPayload.length);
    // Stored bytes are the re-encoded PNG: same pixels as what was sent.
    const sent = await sharp(original).raw().toBuffer();
    expect(sha(await sharp(file.rawPayload).raw().toBuffer())).toBe(sha(sent));

    const thumb = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${att.id}/thumb`,
      headers: { cookie: owner },
    });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/webp');
    expect(thumb.headers['cache-control']).toContain('immutable');
    expect(Number(thumb.headers['content-length'])).toBe(thumb.rawPayload.length);
    expect((await sharp(thumb.rawPayload).metadata()).format).toBe('webp');
  });

  it('serves a downloaded file under its own name', async () => {
    const { payload, headers } = multipartBody(
      Buffer.from('plain text body'),
      'orçamento.txt',
      'text/plain',
    );
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/files`,
      headers: { ...headers, cookie: owner },
      payload,
    });
    expect(res.statusCode).toBe(201);
    const att = res.json() as Attachment;
    const file = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${att.id}/file`,
      headers: { cookie: owner },
    });
    expect(file.body).toBe('plain text body');
    expect(file.headers['content-disposition']).toContain("filename*=UTF-8''or%C3%A7amento.txt");
  });

  it('answers another account, an anonymous caller and a missing object with 404/401', async () => {
    const att = (await upload(await png())).json() as Attachment;
    for (const variant of ['file', 'thumb']) {
      const other = await t.app.inject({
        method: 'GET',
        url: `/api/attachments/${att.id}/${variant}`,
        headers: { cookie: stranger },
      });
      expect(other.statusCode).toBe(404);
      const anon = await t.app.inject({
        method: 'GET',
        url: `/api/attachments/${att.id}/${variant}`,
      });
      expect(anon.statusCode).toBe(401);
    }
    // A row whose object is gone from the bucket is a 404, not a 500.
    const row = await rowOf(att.id);
    await s3.remove('attachments', row.storageKey);
    const gone = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${att.id}/file`,
      headers: { cookie: owner },
    });
    expect(gone.statusCode).toBe(404);
  });

  it('keeps the bucket private: the object is unreachable without the API', async () => {
    const att = (await upload(await png())).json() as Attachment;
    const row = await rowOf(att.id);
    const cfg = server;
    const direct = await fetch(
      `${cfg.endpoint}/${(t.config.s3 as { bucket: string }).bucket}/openkeep-test/attachments/${row.storageKey}`,
    );
    expect(direct.status).toBe(403);
  });

  it('deletes both objects with the attachment, and on trash empty', async () => {
    const att = (await upload(await png())).json() as Attachment;
    const row = await rowOf(att.id);
    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${att.id}`,
      headers: { cookie: owner },
    });
    expect(del.statusCode).toBe(204);
    expect(await s3.exists('attachments', row.storageKey)).toBe(false);
    expect(await s3.exists('thumbs', row.thumbKey!)).toBe(false);

    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: owner },
        payload: { title: 'Doomed' },
      })
    ).json() as FullNote;
    const doomed = (await upload(await png(), note.id)).json() as Attachment;
    const doomedRow = await rowOf(doomed.id);
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/trash`,
      headers: { cookie: owner },
    });
    expect(await s3.exists('attachments', doomedRow.storageKey)).toBe(true);
    const empty = await t.app.inject({
      method: 'POST',
      url: '/api/notes/trash/empty',
      headers: { cookie: owner },
    });
    expect(empty.statusCode).toBeLessThan(300);
    expect(await s3.exists('attachments', doomedRow.storageKey)).toBe(false);
    expect(await s3.exists('thumbs', doomedRow.thumbKey!)).toBe(false);
  });

  it('copies a note with server-side copies, independent of the original', async () => {
    const src = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: owner },
        payload: { title: 'Source' },
      })
    ).json() as FullNote;
    const att = (await upload(await png(32, 32), src.id)).json() as Attachment;
    const copy = (
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${src.id}/copy`,
        headers: { cookie: owner },
      })
    ).json() as FullNote;
    const copied = copy.attachments[0]!;
    const [from, to] = [await rowOf(att.id), await rowOf(copied.id)];
    expect(to.storageKey).not.toBe(from.storageKey);
    expect(to.thumbKey).not.toBe(from.thumbKey);
    expect(await s3.exists('attachments', to.storageKey)).toBe(true);
    expect(await s3.exists('thumbs', to.thumbKey!)).toBe(true);

    await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${att.id}`,
      headers: { cookie: owner },
    });
    const still = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${copied.id}/file`,
      headers: { cookie: owner },
    });
    expect(still.statusCode).toBe(200);
  });

  it('replaces a drawing under new keys and removes the old objects (the ?v= bust)', async () => {
    const data: DrawingData = {
      version: 1,
      width: 800,
      height: 600,
      background: 'none',
      strokes: [{ tool: 'pen', color: '#000000', size: 4, points: [10, 10, 50, 50] }],
    };
    const first = drawingMultipart(await png(100, 80, 10), data);
    const created = (
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${noteId}/drawings`,
        headers: { ...first.headers, cookie: owner },
        payload: first.payload,
      })
    ).json() as Attachment;
    const before = await rowOf(created.id);

    const second = drawingMultipart(await png(120, 90, 90), data);
    const updated = (
      await t.app.inject({
        method: 'PUT',
        url: `/api/attachments/${created.id}/drawing`,
        headers: { ...second.headers, cookie: owner },
        payload: second.payload,
      })
    ).json() as Attachment;
    const after = await rowOf(created.id);
    expect(after.storageKey).not.toBe(before.storageKey);
    expect(await s3.exists('attachments', before.storageKey)).toBe(false);
    expect(await s3.exists('thumbs', before.thumbKey!)).toBe(false);
    expect(updated.updatedAt).not.toBe(created.updatedAt);

    const file = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${created.id}/file?v=${encodeURIComponent(updated.updatedAt)}`,
      headers: { cookie: owner },
    });
    expect((await sharp(file.rawPayload).metadata()).width).toBe(120);
  });

  it('serves a public share link without a session, scoped to its note', async () => {
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: owner },
        payload: { title: 'Shared photo' },
      })
    ).json() as FullNote;
    const att = (await upload(await png(40, 40), note.id)).json() as Attachment;
    const { url } = (
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/share-link`,
        headers: { cookie: owner },
        payload: { expiresInDays: null },
      })
    ).json() as ShareLink;
    const token = new URL(url!).pathname.slice(3);
    const pub = (
      await t.app.inject({ method: 'GET', url: `/api/public/notes/${token}` })
    ).json() as PublicNote;
    expect(pub.attachments.map((a) => a.id)).toEqual([att.id]);
    for (const variant of ['file', 'thumb']) {
      const res = await t.app.inject({
        method: 'GET',
        url: `/api/public/notes/${token}/attachments/${att.id}/${variant}`,
      });
      expect(res.statusCode).toBe(200);
      expect(Number(res.headers['content-length'])).toBe(res.rawPayload.length);
      expect(res.headers['x-robots-tag']).toContain('noindex');
    }
    // Another note's attachment through this token is a 404.
    const other = (await upload(await png(), noteId)).json() as Attachment;
    const leak = await t.app.inject({
      method: 'GET',
      url: `/api/public/notes/${token}/attachments/${other.id}/file`,
    });
    expect(leak.statusCode).toBe(404);
  });

  it('counts attachment bytes against the quota the same way', async () => {
    const quota = await createTestApp({
      ...s3Env(await server.newBucket()),
      USER_STORAGE_QUOTA_MB: '1',
    });
    try {
      const cookie = await quota.signUp('quota-s3@example.com', 'Quota');
      const note = (
        await quota.app.inject({
          method: 'POST',
          url: '/api/notes',
          headers: { cookie },
          payload: { title: 'q' },
        })
      ).json() as FullNote;
      const put = async (bytes: number) => {
        const { payload, headers } = multipartBody(Buffer.alloc(bytes, 'a'), 'n.txt', 'text/plain');
        return quota.app.inject({
          method: 'POST',
          url: `/api/notes/${note.id}/files`,
          headers: { ...headers, cookie },
          payload,
        });
      };
      expect((await put(600_000)).statusCode).toBe(201);
      const refused = await put(600_000);
      expect(refused.statusCode).toBe(413);
      expect(refused.json().code).toBe('storage_quota_exceeded');
      // The refusal wrote nothing to the bucket.
      expect(await collect(quota.storage.list('attachments'))).toHaveLength(1);
      const usage = await quota.app.inject({
        method: 'GET',
        url: '/api/storage',
        headers: { cookie },
      });
      expect(usage.json()).toEqual({ usedBytes: 600_000, quotaBytes: 1024 * 1024 });
    } finally {
      await quota.close();
    }
  });

  it('puts a streamed attachment into the export zip', async () => {
    const att = (await upload(await png(50, 50, 77))).json() as Attachment;
    const row = await rowOf(att.id);
    const start = await t.app.inject({
      method: 'POST',
      url: '/api/export',
      headers: { cookie: owner },
    });
    const { jobId } = start.json();
    await runExport(t.db, t.storage, jobId);
    const [job] = await t.db.select().from(userJobs).where(eq(userJobs.id, jobId));
    expect(job?.status).toBe('done');

    const names = await new Promise<string[]>((resolve, reject) => {
      const found: string[] = [];
      yauzl.open(t.storage.scratchPath(job!.fileKey!), { lazyEntries: true }, (err, zip) => {
        if (err || !zip) return reject(err);
        zip.on('entry', (e) => {
          found.push(e.fileName);
          zip.readEntry();
        });
        zip.on('end', () => resolve(found));
        zip.readEntry();
      });
    });
    expect(names.some((n) => n.endsWith(`/${row.storageKey}`))).toBe(true);

    const download = await t.app.inject({
      method: 'GET',
      url: `/api/jobs/${jobId}/download`,
      headers: { cookie: owner },
    });
    expect(download.statusCode).toBe(200);
    expect(Number(download.headers['content-length'])).toBe(download.rawPayload.length);
  });

  it('reconciles orphans in the bucket, honoring the grace period', async () => {
    const referenced = await collect(s3.list('attachments'));
    expect(referenced.length).toBeGreaterThan(0);
    const orphan = s3.newKey('bin');
    await s3.write('attachments', orphan, Buffer.from('orphan'));

    // Fresh objects are inside the 24h grace: nothing goes.
    expect(await reconcileStorage(t.db, t.storage)).toBe(0);
    expect(await s3.exists('attachments', orphan)).toBe(true);

    // Two days on, the unreferenced object goes and the referenced ones stay.
    const later = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    const known = new Set((await t.db.select().from(attachments)).map((r) => r.storageKey));
    const removed = await reconcileStorage(t.db, t.storage, later);
    expect(await s3.exists('attachments', orphan)).toBe(false);
    // (One earlier test deleted a row's object on purpose; the others must all be there.)
    for (const { key } of referenced) {
      if (known.has(key)) expect(await s3.exists('attachments', key)).toBe(true);
    }
    expect(removed).toBeGreaterThanOrEqual(1);
  });

  it('writes the scheduled backup to the bucket and rotates it there', async () => {
    const bucketApp = await createTestApp({
      ...s3Env(await server.newBucket('bk/')),
      BACKUP_TARGET: 'bucket',
    });
    try {
      const cookie = await bucketApp.signUp('bk@example.com', 'Bk');
      await bucketApp.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload: { title: 'Backed up' },
      });
      const base = { dir: os.tmpdir(), keep: 2, target: 'bucket' as const };
      for (const day of ['01', '02', '03']) {
        const res = await runScheduledBackup(bucketApp.db, bucketApp.storage, {
          ...base,
          now: new Date(`2026-07-${day}T03:00:00Z`),
        });
        expect(res).toMatchObject({ written: 1, failed: 0 });
      }
      const keys = (await collect(bucketApp.storage.list('backups'))).map((o) => o.key);
      expect(keys).toHaveLength(2);
      expect(keys.every((k) => /^[^/]+\/openkeep-2026070[23]T030000Z\.zip$/.test(k))).toBe(true);
      // No scratch zip is left behind.
      expect(await fsp.readdir(path.join(bucketApp.config.storageDirAbs, 'exports'))).toEqual([]);
    } finally {
      await bucketApp.close();
    }
  });
});
