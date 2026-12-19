import type { Attachment, FullNote, NoteContentResult, NoteVersionMeta } from '@openkeep/shared';
import { contentHash, newId } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachments } from '../../src/db/schema/attachments.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * The server half of the local-first client (DECISIONS #63): a content write
 * that waited offline names the version it was made on, and an upload that
 * waited offline names its attachment, so neither a moved note nor a retried
 * request can lose or duplicate anything.
 */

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

const ebml = () =>
  Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('\x42\x86\x81\x01webm'),
    Buffer.from('A_OPUS'),
    Buffer.alloc(64),
  ]);

describe('offline sync', () => {
  let t: TestApp;
  let cookie: string;
  let otherCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('device@example.com', 'Device');
    otherCookie = await t.signUp('stranger@example.com', 'Stranger');
  });
  afterAll(async () => {
    await t.close();
  });

  const create = async (body: Record<string, unknown>) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: body,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };
  const patch = (id: string, payload: Record<string, unknown>, as = cookie) =>
    t.app.inject({ method: 'PATCH', url: `/api/notes/${id}`, headers: { cookie: as }, payload });
  const versions = async (id: string) =>
    (
      await t.app.inject({ method: 'GET', url: `/api/notes/${id}/versions`, headers: { cookie } })
    ).json() as NoteVersionMeta[];
  const versionText = async (id: string, versionId: string) =>
    (
      await t.app.inject({
        method: 'GET',
        url: `/api/notes/${id}/versions/${versionId}/download`,
        headers: { cookie },
      })
    ).body;
  const getNote = async (id: string) => {
    const res = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    return (res.json() as FullNote[]).find((n) => n.id === id)!;
  };

  describe('content conflicts', () => {
    it('applies a write whose base still matches the server', async () => {
      const n = await create({ title: 'Base', bodyHtml: '<p>server</p>' });
      const res = await patch(n.id, {
        bodyHtml: '<p>offline edit</p>',
        base: { bodyHtml: contentHash(n.bodyHtml) },
      });
      expect(res.statusCode).toBe(200);
      const result = res.json() as NoteContentResult;
      expect(result.bodyHtml).toBe('<p>offline edit</p>');
      expect(result.conflicts).toBeUndefined();
    });

    it('keeps the server text and files the device text in version history when the base moved', async () => {
      const n = await create({ title: 'Shared', bodyHtml: '<p>original</p>' });
      const seenByDevice = contentHash(n.bodyHtml);
      // Another device saves first.
      expect((await patch(n.id, { bodyHtml: '<p>from the phone</p>' })).statusCode).toBe(200);

      const res = await patch(n.id, {
        bodyHtml: '<p>from the laptop</p>',
        base: { bodyHtml: seenByDevice },
      });
      expect(res.statusCode).toBe(200);
      const result = res.json() as NoteContentResult;
      expect(result.conflicts).toEqual(['bodyHtml']);
      expect(result.bodyHtml).toBe('<p>from the phone</p>');
      expect((await getNote(n.id)).bodyHtml).toBe('<p>from the phone</p>');

      // Both texts survive: the winner as it stood, and the loser on top.
      const history = await versions(n.id);
      const texts = await Promise.all(history.map((v) => versionText(n.id, v.id)));
      expect(texts[0]).toContain('from the laptop');
      expect(texts.some((x) => x.includes('from the phone'))).toBe(true);
    });

    it('decides per field: a moved title does not block an unmoved body', async () => {
      const n = await create({ title: 'Old title', bodyHtml: '<p>old body</p>' });
      const base = { title: contentHash(n.title), bodyHtml: contentHash(n.bodyHtml) };
      await patch(n.id, { title: 'Phone title' });

      const res = await patch(n.id, {
        title: 'Laptop title',
        bodyHtml: '<p>laptop body</p>',
        base,
      });
      const result = res.json() as NoteContentResult;
      expect(result.conflicts).toEqual(['title']);
      expect(result.title).toBe('Phone title');
      expect(result.bodyHtml).toBe('<p>laptop body</p>');

      // The preserved version is the laptop's whole note.
      const [newest] = await versions(n.id);
      const text = await versionText(n.id, newest!.id);
      expect(text).toContain('Laptop title');
      expect(text).toContain('laptop body');
    });

    it('is not a conflict when the server already holds the same text', async () => {
      const n = await create({ title: 'Same', bodyHtml: '<p>a</p>' });
      const base = { bodyHtml: contentHash(n.bodyHtml) };
      await patch(n.id, { bodyHtml: '<p>typed on both</p>' });
      const before = (await versions(n.id)).length;

      const res = await patch(n.id, { bodyHtml: '<p>typed on both</p>', base });
      expect((res.json() as NoteContentResult).conflicts).toBeUndefined();
      expect((await versions(n.id)).length).toBe(before);
    });

    it('leaves the note untouched when every field conflicts', async () => {
      const n = await create({ title: 'Frozen', bodyHtml: '<p>x</p>' });
      const base = { bodyHtml: contentHash(n.bodyHtml) };
      const moved = (await patch(n.id, { bodyHtml: '<p>y</p>' })).json() as NoteContentResult;

      const res = await patch(n.id, { bodyHtml: '<p>z</p>', base });
      const result = res.json() as NoteContentResult;
      expect(result.conflicts).toEqual(['bodyHtml']);
      expect(result.updatedAt).toBe(moved.updatedAt);
    });

    it('without a base, the write stays last-writer-wins', async () => {
      const n = await create({ title: 'Live', bodyHtml: '<p>1</p>' });
      await patch(n.id, { bodyHtml: '<p>2</p>' });
      const res = await patch(n.id, { bodyHtml: '<p>3</p>' });
      expect((res.json() as NoteContentResult).bodyHtml).toBe('<p>3</p>');
      expect((res.json() as NoteContentResult).conflicts).toBeUndefined();
    });

    it('compares against the sanitized text, so markup the server strips is no conflict', async () => {
      const n = await create({ title: 'Clean', bodyHtml: '<p>a</p>' });
      const base = { bodyHtml: contentHash(n.bodyHtml) };
      await patch(n.id, { bodyHtml: '<p>b</p>' });
      // Same as the server's text once the script is stripped.
      const res = await patch(n.id, { bodyHtml: '<p>b<script>x</script></p>', base });
      expect((res.json() as NoteContentResult).conflicts).toBeUndefined();
    });

    it('rejects a malformed base', async () => {
      const n = await create({ title: 'Bad', bodyHtml: '' });
      const res = await patch(n.id, { title: 'x', base: { title: 'y'.repeat(65) } });
      expect(res.statusCode).toBe(400);
    });

    it('a stranger still gets a 404, base or not', async () => {
      const n = await create({ title: 'Mine', bodyHtml: '' });
      const res = await patch(n.id, { title: 'x', base: { title: contentHash('') } }, otherCookie);
      expect(res.statusCode).toBe(404);
    });
  });

  describe('idempotent uploads', () => {
    let noteId: string;
    beforeAll(async () => {
      noteId = (await create({ title: 'Media' })).id;
    });

    const upload = async (
      route: 'attachments' | 'audio' | 'files',
      buf: Buffer,
      id: string | undefined,
      opts: { as?: string; note?: string } = {},
    ) => {
      const [name, type] =
        route === 'attachments'
          ? ['p.png', 'image/png']
          : route === 'audio'
            ? ['r.webm', 'audio/webm']
            : ['n.txt', 'text/plain'];
      const { payload, headers } = multipartBody(buf, name, type);
      return t.app.inject({
        method: 'POST',
        url: `/api/notes/${opts.note ?? noteId}/${route}${id ? `?id=${id}` : ''}`,
        headers: { ...headers, cookie: opts.as ?? cookie },
        payload,
      });
    };
    const png = () =>
      sharp({ create: { width: 8, height: 6, channels: 3, background: '#f00' } })
        .png()
        .toBuffer();
    const rowsWithId = async (id: string) =>
      t.db.select().from(attachments).where(eq(attachments.id, id));

    it.each([
      ['attachments' as const, png],
      ['audio' as const, async () => ebml()],
      ['files' as const, async () => Buffer.from('plain text file')],
    ])(
      'a replayed %s upload returns the first attachment instead of a second one',
      async (route, body) => {
        const id = newId();
        const first = await upload(route, await body(), id);
        expect(first.statusCode).toBe(201);
        expect((first.json() as Attachment).id).toBe(id);

        const again = await upload(route, await body(), id);
        expect(again.statusCode).toBe(200);
        expect(again.json()).toEqual(first.json());
        expect(await rowsWithId(id)).toHaveLength(1);

        const note = await getNote(noteId);
        expect(note.attachments.filter((a) => a.id === id)).toHaveLength(1);
      },
    );

    it('without an id, two uploads are two attachments (unchanged)', async () => {
      const a = await upload('files', Buffer.from('one'), undefined);
      const b = await upload('files', Buffer.from('one'), undefined);
      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect((a.json() as Attachment).id).not.toBe((b.json() as Attachment).id);
    });

    it('an id already used on another note is a conflict, and reveals nothing', async () => {
      const id = newId();
      expect((await upload('files', Buffer.from('x'), id)).statusCode).toBe(201);
      const other = await create({ title: 'Other' });
      const res = await upload('files', Buffer.from('x'), id, { note: other.id });
      expect(res.statusCode).toBe(409);
      expect(JSON.stringify(res.json())).not.toContain('Media');
    });

    it('a stranger replaying an id on my note gets 404, not my attachment', async () => {
      const id = newId();
      expect((await upload('files', Buffer.from('secret'), id)).statusCode).toBe(201);
      const res = await upload('files', Buffer.from('secret'), id, { as: otherCookie });
      expect(res.statusCode).toBe(404);
    });

    it('two attempts racing each other still store one attachment', async () => {
      const id = newId();
      const buf = await png();
      const [a, b] = await Promise.all([
        upload('attachments', buf, id),
        upload('attachments', buf, id),
      ]);
      // The loser of the insert race answers like a fresh upload; either way
      // both point at the same single row.
      expect([a.statusCode, b.statusCode].every((c) => c === 200 || c === 201)).toBe(true);
      expect((a.json() as Attachment).id).toBe(id);
      expect((b.json() as Attachment).id).toBe(id);
      expect(await rowsWithId(id)).toHaveLength(1);
    });

    it('rejects an id that is not a uuid', async () => {
      const res = await upload('files', Buffer.from('x'), 'not-a-uuid');
      expect(res.statusCode).toBe(400);
    });
  });
});
