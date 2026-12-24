import type { Attachment, FullNote, PublicNote, ShareLink } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachments } from '../../src/db/schema/attachments.js';
import { noteShareLinks } from '../../src/db/schema/sharing.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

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

describe('public share links', () => {
  let t: TestApp;
  let owner: string;
  let other: string;

  beforeAll(async () => {
    t = await createTestApp();
    owner = await t.signUp('link-owner@example.com', 'Owner');
    other = await t.signUp('link-other@example.com', 'Other');
  });
  afterAll(async () => {
    await t.close();
  });

  const createNote = async (payload: Record<string, unknown>, cookie = owner) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const createLink = async (noteId: string, cookie = owner, expiresInDays: number | null = null) =>
    t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/share-link`,
      headers: { cookie },
      payload: { expiresInDays },
    });

  /** What a reader does: the token in the path, no cookie anywhere. */
  const readPublic = (url: string) =>
    t.app.inject({ method: 'GET', url: `/api/public/notes/${new URL(url).pathname.slice(3)}` });

  it('serves the note to anyone holding the link, with no session', async () => {
    const note = await createNote({ title: 'Recipe', bodyHtml: '<p>Two eggs</p>' });
    const created = await createLink(note.id);
    expect(created.statusCode).toBe(201);
    const { url, expiresAt } = created.json() as ShareLink;
    if (!url) throw new Error('no url');
    expect(url).toMatch(/^http.*\/s\/[A-Za-z0-9_-]+$/);
    expect(expiresAt).toBeNull();

    // The owner's GET reports the same address — it is stored, not one-shot.
    const mine = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: owner },
    });
    expect((mine.json() as ShareLink).url).toBe(url);

    const res = await readPublic(url);
    expect(res.statusCode).toBe(200);
    const publicNote = res.json() as PublicNote;
    expect(publicNote.title).toBe('Recipe');
    expect(publicNote.bodyHtml).toContain('Two eggs');
    expect(res.headers['x-robots-tag']).toContain('noindex');
    // Nothing per-user and nobody's identity rides along.
    expect(Object.keys(publicNote)).not.toContain('collaborators');
    expect(Object.keys(publicNote)).not.toContain('labelIds');
    expect(Object.keys(publicNote)).not.toContain('reminder');
  });

  it('carries checklist items in order', async () => {
    const note = await createNote({
      type: 'list',
      title: 'Groceries',
      items: [{ text: 'Milk' }, { text: 'Bread', checked: true }],
    });
    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');
    const publicNote = (await readPublic(url)).json() as PublicNote;
    expect(publicNote.type).toBe('list');
    expect(publicNote.items.map((i) => i.text)).toEqual(['Milk', 'Bread']);
    expect(publicNote.items[1]?.checked).toBe(true);
  });

  it('serves the note’s attachments and nothing else', async () => {
    const note = await createNote({ title: 'With a photo' });
    const png = await sharp({
      create: { width: 32, height: 24, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    const { payload, headers } = multipartBody(png, 'x.png', 'image/png');
    const uploaded = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { ...headers, cookie: owner },
      payload,
    });
    const att = uploaded.json() as Attachment;

    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');
    const token = new URL(url).pathname.slice(3);

    const publicNote = (await readPublic(url)).json() as PublicNote;
    expect(publicNote.attachments.map((a) => a.id)).toEqual([att.id]);

    for (const variant of ['file', 'thumb'] as const) {
      const bytes = await t.app.inject({
        method: 'GET',
        url: `/api/public/notes/${token}/attachments/${att.id}/${variant}`,
      });
      expect(bytes.statusCode).toBe(200);
      expect(bytes.rawPayload.length).toBeGreaterThan(0);
    }

    // A player on the public page asks for a recording in parts.
    const part = await t.app.inject({
      method: 'GET',
      url: `/api/public/notes/${token}/attachments/${att.id}/file`,
      headers: { range: 'bytes=0-3' },
    });
    expect(part.statusCode).toBe(206);
    expect(part.rawPayload).toHaveLength(4);
    expect(part.headers['x-robots-tag']).toBe('noindex, nofollow');

    // An attachment of another note is a 404 through this token: the token
    // scopes the lookup, which is what a signed URL would have bought.
    const stranger = await createNote({ title: 'Not shared' });
    const strangerPart = multipartBody(png, 'y.png', 'image/png');
    const otherUpload = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${stranger.id}/attachments`,
      headers: { ...strangerPart.headers, cookie: owner },
      payload: strangerPart.payload,
    });
    const otherAtt = otherUpload.json() as Attachment;
    const leak = await t.app.inject({
      method: 'GET',
      url: `/api/public/notes/${token}/attachments/${otherAtt.id}/file`,
    });
    expect(leak.statusCode).toBe(404);
  });

  it('publishes a photo without its metadata, its file name or where it is stored', async () => {
    // A phone photo: EXIF with a camera and GPS position, under a revealing name.
    const photo = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 10, b: 10 } },
    })
      .jpeg()
      .withExif({
        IFD0: { Make: 'SecretCam', Model: 'Model-X' },
        IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '3/1 43/1 0/1' },
      })
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const note = await createNote({ title: 'Holiday' });
    const { payload, headers } = multipartBody(photo, 'home-address-photo.jpg', 'image/jpeg');
    const uploaded = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { ...headers, cookie: owner },
      payload,
    });
    expect(uploaded.statusCode).toBe(201);
    const att = uploaded.json() as Attachment;

    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');
    const token = new URL(url).pathname.slice(3);
    const res = await readPublic(url);
    // The page names the picture by its place in the stack; nothing in what it
    // receives could name it otherwise.
    expect(res.body).not.toContain('home-address-photo');
    expect(res.body).not.toMatch(/storage|\.jpg|\/var\/|attachments\//i);
    const [published] = (res.json() as PublicNote).attachments;
    expect(published?.filename).toBeNull();

    for (const variant of ['file', 'thumb'] as const) {
      const bytes = await t.app.inject({
        method: 'GET',
        url: `/api/public/notes/${token}/attachments/${att.id}/${variant}`,
      });
      expect(bytes.statusCode).toBe(200);
      const meta = await sharp(bytes.rawPayload).metadata();
      expect(meta.exif).toBeUndefined();
      expect(bytes.rawPayload.includes('SecretCam')).toBe(false);
      expect(bytes.headers['content-disposition'] ?? '').not.toContain('home-address-photo');
    }
  });

  it('only the owner can issue, see or revoke the link', async () => {
    const note = await createNote({ title: 'Shared with an editor' });
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: owner },
      payload: { email: 'link-other@example.com', role: 'collaborator' },
    });
    expect(invite.statusCode).toBe(201);

    expect((await createLink(note.id, other)).statusCode).toBe(403);
    const theirs = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: other },
    });
    expect(theirs.statusCode).toBe(403);
    const theirRevoke = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: other },
    });
    expect(theirRevoke.statusCode).toBe(403);
  });

  it('re-issuing replaces the address and revoking kills it', async () => {
    const note = await createNote({ title: 'Rotating' });
    const first = ((await createLink(note.id)).json() as ShareLink).url;
    const second = ((await createLink(note.id)).json() as ShareLink).url;
    if (!first || !second) throw new Error('no url');
    expect(second).not.toBe(first);
    expect((await readPublic(first)).statusCode).toBe(404);
    expect((await readPublic(second)).statusCode).toBe(200);

    const revoked = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: owner },
    });
    expect(revoked.statusCode).toBe(204);
    expect((await readPublic(second)).statusCode).toBe(404);
    const after = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: owner },
    });
    expect((after.json() as ShareLink).url).toBeNull();
  });

  it('goes dark while the note is in the trash and comes back on restore', async () => {
    const note = await createNote({ title: 'Trashable' });
    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');

    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/trash`,
      headers: { cookie: owner },
    });
    expect((await readPublic(url)).statusCode).toBe(404);

    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/restore`,
      headers: { cookie: owner },
    });
    expect((await readPublic(url)).statusCode).toBe(200);
  });

  it('stops resolving once it expires', async () => {
    const note = await createNote({ title: 'Expiring' });
    const created = await createLink(note.id, owner, 7);
    const { url, expiresAt } = created.json() as ShareLink;
    if (!url) throw new Error('no url');
    expect(expiresAt).not.toBeNull();
    expect((await readPublic(url)).statusCode).toBe(200);

    // Aged past its date in place — the same row the route reads.
    await t.db
      .update(noteShareLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(noteShareLinks.noteId, note.id));
    expect((await readPublic(url)).statusCode).toBe(404);
  });

  it('gives an unknown token the same nothing a revoked one gets', async () => {
    const unknown = await t.app.inject({
      method: 'GET',
      url: '/api/public/notes/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    });
    expect(unknown.statusCode).toBe(404);
    const malformed = await t.app.inject({ method: 'GET', url: '/api/public/notes/nope' });
    expect(malformed.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('shows a note’s attachments without their machine-read words, and no per-user fields', async () => {
    const note = await createNote({ title: 'Read by OCR' });
    const png = await sharp({
      create: { width: 32, height: 24, channels: 3, background: { r: 9, g: 9, b: 9 } },
    })
      .png()
      .toBuffer();
    const { payload, headers } = multipartBody(png, 'ocr.png', 'image/png');
    const uploaded = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { ...headers, cookie: owner },
      payload,
    });
    const att = uploaded.json() as Attachment;
    // The account owns the words an engine read out of the picture.
    await t.db
      .update(attachments)
      .set({ text: 'private words from the OCR', textStatus: 'done' })
      .where(eq(attachments.id, att.id));
    // And the owner's own board state: pinned and archived.
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${note.id}/state`,
      headers: { cookie: owner },
      payload: { pinned: true, archived: true },
    });
    const mine = (
      await t.app.inject({
        method: 'GET',
        url: `/api/notes/${note.id}`,
        headers: { cookie: owner },
      })
    ).json() as FullNote;
    expect(mine.attachments[0]?.text).toBe('private words from the OCR');

    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');
    const res = await readPublic(url);
    expect(res.statusCode).toBe(200);
    const publicNote = res.json() as PublicNote;
    expect(publicNote.attachments).toHaveLength(1);
    expect(publicNote.attachments[0]?.text).toBeNull();
    expect(publicNote.attachments[0]?.textStatus).toBeNull();
    expect(res.body).not.toContain('private words from the OCR');
    for (const key of ['pinned', 'archived', 'position', 'labelIds', 'reminder', 'role']) {
      expect(Object.keys(publicNote)).not.toContain(key);
    }
  });

  it('serves an image inline and a PDF as a download, both marked noindex', async () => {
    const note = await createNote({ title: 'Mixed attachments' });
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 5, g: 5, b: 5 } },
    })
      .png()
      .toBuffer();
    const image = multipartBody(png, 'pic.png', 'image/png');
    const imageAtt = (
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments`,
        headers: { ...image.headers, cookie: owner },
        payload: image.payload,
      })
    ).json() as Attachment;
    const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 0x20)]);
    const pdf = multipartBody(pdfBytes, 'Budget.pdf', 'application/pdf');
    const pdfRes = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/files`,
      headers: { ...pdf.headers, cookie: owner },
      payload: pdf.payload,
    });
    expect(pdfRes.statusCode).toBe(201);
    const pdfAtt = pdfRes.json() as Attachment;
    expect(pdfAtt.kind).toBe('file');

    const { url } = (await createLink(note.id)).json() as ShareLink;
    if (!url) throw new Error('no url');
    const token = new URL(url).pathname.slice(3);
    const bytes = (id: string) =>
      t.app.inject({
        method: 'GET',
        url: `/api/public/notes/${token}/attachments/${id}/file`,
      });

    const img = await bytes(imageAtt.id);
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['content-disposition']).toBeUndefined();
    expect(img.headers['x-robots-tag']).toContain('noindex');
    expect(img.headers['x-content-type-options']).toBe('nosniff');

    const doc = await bytes(pdfAtt.id);
    expect(doc.statusCode).toBe(200);
    expect(doc.headers['content-type']).toBe('application/pdf');
    // A file downloads, it never renders on our own origin.
    expect(String(doc.headers['content-disposition'])).toMatch(
      /^attachment; filename="Budget\.pdf"/,
    );
    expect(doc.headers['x-robots-tag']).toContain('noindex');
  });

  it('needs a session to manage the link', async () => {
    const note = await createNote({ title: 'Anonymous attempt' });
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/share-link`,
      payload: { expiresInDays: null },
    });
    expect(res.statusCode).toBe(401);
  });
});

/**
 * The anonymous surface is the one place a stranger can hammer us for free, so
 * the per-minute budgets are part of the contract. Each test gets its own app:
 * the budget is per client address and in the app's memory, and spending it
 * must not starve the other tests of this file.
 */
describe('public share link rate limits', () => {
  const setup = async () => {
    const app = await createTestApp();
    const cookie = await app.signUp('limits-owner@example.com', 'Owner');
    const created = await app.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'Popular' },
    });
    const note = created.json() as FullNote;
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 1, g: 1, b: 1 } },
    })
      .png()
      .toBuffer();
    const { payload, headers } = multipartBody(png, 'p.png', 'image/png');
    const att = (
      await app.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments`,
        headers: { ...headers, cookie },
        payload,
      })
    ).json() as Attachment;
    const link = await app.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie },
      payload: { expiresInDays: null },
    });
    const token = new URL((link.json() as ShareLink).url as string).pathname.slice(3);
    return { app, token, attachmentId: att.id };
  };

  it('answers 429 to the 61st read of a public note in a minute', async () => {
    const { app, token } = await setup();
    try {
      const read = () => app.app.inject({ method: 'GET', url: `/api/public/notes/${token}` });
      for (let i = 0; i < 60; i++) {
        const res = await read();
        expect({ i, status: res.statusCode }).toEqual({ i, status: 200 });
      }
      const over = await read();
      expect(over.statusCode).toBe(429);
      // A different address has its own budget.
      const other = await app.app.inject({
        method: 'GET',
        url: `/api/public/notes/${token}`,
        remoteAddress: '10.77.0.2',
      });
      expect(other.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('answers 429 to the 121st attachment download in a minute', async () => {
    const { app, token, attachmentId } = await setup();
    try {
      const get = () =>
        app.app.inject({
          method: 'GET',
          url: `/api/public/notes/${token}/attachments/${attachmentId}/thumb`,
        });
      for (let i = 0; i < 120; i++) {
        const res = await get();
        expect({ i, status: res.statusCode }).toEqual({ i, status: 200 });
      }
      expect((await get()).statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });
});
