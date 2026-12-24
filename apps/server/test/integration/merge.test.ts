import type { Attachment, FullNote } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachments } from '../../src/db/schema/attachments.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('merging notes', () => {
  let t: TestApp;
  let cookie: string;
  let otherCookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('merger@example.com', 'Merger');
    otherCookie = await t.signUp('bystander@example.com', 'Bystander');
  });
  afterAll(async () => {
    await t.close();
  });

  const create = async (body: Record<string, unknown> = {}, as = cookie) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: as },
      payload: body,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const merge = (noteIds: string[], as = cookie) =>
    t.app.inject({
      method: 'POST',
      url: '/api/notes/merge',
      headers: { cookie: as },
      payload: { noteIds },
    });

  const get = async (id: string, as = cookie) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${id}`,
      headers: { cookie: as },
    });
    return res.json() as FullNote;
  };

  it('folds text notes into the first one and trashes the rest', async () => {
    const a = await create({ title: 'Trip', bodyHtml: '<p>flights booked</p>' });
    const b = await create({ title: 'Hotel', bodyHtml: '<p>check in <strong>friday</strong></p>' });
    const c = await create({ bodyHtml: '<p>untitled tail</p>' });

    const res = await merge([a.id, b.id, c.id]);
    expect(res.statusCode).toBe(200);
    const merged = res.json() as FullNote;

    // The survivor keeps its own id and title — deep links do not break.
    expect(merged.id).toBe(a.id);
    expect(merged.title).toBe('Trip');
    expect(merged.bodyHtml).toContain('flights booked');
    // A source title becomes a section head, not a second document title.
    expect(merged.bodyHtml).toContain('<h2>Hotel</h2>');
    expect(merged.bodyHtml).toContain('<strong>friday</strong>');
    expect(merged.bodyHtml).toContain('untitled tail');
    expect(merged.trashedAt).toBeNull();

    expect((await get(b.id)).trashedAt).not.toBeNull();
    expect((await get(c.id)).trashedAt).not.toBeNull();
  });

  it('leaves the pre-merge content in the version history', async () => {
    const a = await create({ title: 'Before', bodyHtml: '<p>original</p>' });
    const b = await create({ bodyHtml: '<p>added</p>' });
    await merge([a.id, b.id]);

    const res = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${a.id}/versions`,
      headers: { cookie },
    });
    expect(res.json()).toHaveLength(1);
  });

  it('appends items when the survivor is a list, titles included', async () => {
    const list = await create({
      type: 'list',
      title: 'Groceries',
      items: [{ text: 'milk', checked: false, indent: 0 }],
    });
    const otherList = await create({
      type: 'list',
      items: [{ text: 'bread', checked: true, indent: 0 }],
    });
    const text = await create({ title: 'Also', bodyHtml: '<p>eggs</p>' });

    const res = await merge([list.id, otherList.id, text.id]);
    expect(res.statusCode).toBe(200);
    const merged = res.json() as FullNote;

    expect(merged.type).toBe('list');
    expect(merged.items.map((i) => i.text)).toEqual(['milk', 'bread', 'Also', 'eggs']);
    // Check state survives the trip.
    expect(merged.items.find((i) => i.text === 'bread')?.checked).toBe(true);
  });

  it('reads a merged list source as markdown when the survivor is text', async () => {
    const text = await create({ title: 'Plan', bodyHtml: '<p>intro</p>' });
    const list = await create({
      type: 'list',
      title: 'Steps',
      items: [
        { text: 'one', checked: true, indent: 0 },
        { text: 'two', checked: false, indent: 0 },
      ],
    });

    const merged = (await merge([text.id, list.id])).json() as FullNote;
    expect(merged.type).toBe('text');
    expect(merged.bodyHtml).toContain('one');
    expect(merged.bodyHtml).toContain('two');
  });

  it('unions my labels onto the survivor', async () => {
    const label = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name: 'travel' },
    });
    const labelId = (label.json() as { id: string }).id;

    const a = await create({ title: 'Keeps labels' });
    const b = await create({ title: 'Brings a label' });
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${b.id}/labels/${labelId}`,
      headers: { cookie },
    });

    const merged = (await merge([a.id, b.id])).json() as FullNote;
    expect(merged.labelIds).toContain(labelId);
  });

  it('rejects a merge that is not entirely mine', async () => {
    const mine = await create({ title: 'Mine' });
    const theirs = await create({ title: 'Theirs' }, otherCookie);

    const res = await merge([mine.id, theirs.id]);
    expect(res.statusCode).toBe(404);
    // Nothing moved.
    expect((await get(theirs.id, otherCookie)).trashedAt).toBeNull();
  });

  it('needs at least two distinct notes', async () => {
    const only = await create({ title: 'Alone' });
    expect((await merge([only.id, only.id])).statusCode).toBe(400);
    const one = await t.app.inject({
      method: 'POST',
      url: '/api/notes/merge',
      headers: { cookie },
      payload: { noteIds: [only.id] },
    });
    expect(one.statusCode).toBe(400);
  });

  it('refuses to merge a trashed note', async () => {
    const a = await create({ title: 'Live' });
    const b = await create({ title: 'Gone' });
    await t.app.inject({ method: 'POST', url: `/api/notes/${b.id}/trash`, headers: { cookie } });

    expect((await merge([a.id, b.id])).statusCode).toBe(409);
  });

  const attachmentsOf = (noteId: string) =>
    t.db.select().from(attachments).where(eq(attachments.noteId, noteId));

  /** Does the backend still hold these bytes? Streams are closed so the test leaks nothing. */
  const stored = async (kind: 'attachments' | 'thumbs', key: string | null) => {
    if (!key) return false;
    const object = await t.storage.open(kind, key);
    object?.stream.destroy();
    return object !== null;
  };

  /**
   * Rows enough for the count the limit checks read. With `bytes`, each row
   * gets a one-byte file too — a merge copies a source's files and refuses
   * to drop one, so a source must have them.
   */
  const addBareAttachments = async (noteId: string, count: number, bytes = false) => {
    const rows = Array.from({ length: count }, (_, i) => ({
      noteId,
      kind: 'image',
      storageKey: `bare-${noteId}-${i}.png`,
      mime: 'image/png',
      size: 1,
    }));
    await t.db.insert(attachments).values(rows);
    if (bytes) {
      for (const row of rows)
        await t.storage.write('attachments', row.storageKey, Buffer.from([0]));
    }
  };

  it('copies a source’s image onto the survivor and leaves the source its own', async () => {
    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 10, b: 10 } },
    })
      .png()
      .toBuffer();
    const boundary = '----okmergeboundary';
    const upload = async (noteId: string) => {
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${noteId}/attachments`,
        headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n`,
          ),
          png,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
      expect(res.statusCode).toBe(201);
      return res.json() as Attachment;
    };

    const survivor = await create({ title: 'Album' });
    const source = await create({ title: 'Holiday photo' });
    const sourceAtt = await upload(source.id);
    const [sourceRow] = await attachmentsOf(source.id);

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(200);
    const merged = res.json() as FullNote;

    // The survivor holds its OWN copy: a new id, new keys, and bytes that exist.
    expect(merged.attachments).toHaveLength(1);
    expect(merged.attachments[0]!.id).not.toBe(sourceAtt.id);
    expect(merged.attachments[0]!.kind).toBe('image');
    const [copyRow] = await attachmentsOf(survivor.id);
    expect(copyRow!.storageKey).not.toBe(sourceRow!.storageKey);
    expect(copyRow!.thumbKey).not.toBe(sourceRow!.thumbKey);
    expect(await stored('attachments', copyRow!.storageKey)).toBe(true);
    expect(await stored('thumbs', copyRow!.thumbKey)).toBe(true);

    // The source went to the trash with its attachment, row and bytes, untouched…
    const [stillSourceRow] = await attachmentsOf(source.id);
    expect(stillSourceRow!.id).toBe(sourceAtt.id);
    expect(stillSourceRow!.storageKey).toBe(sourceRow!.storageKey);
    expect(await stored('attachments', sourceRow!.storageKey)).toBe(true);

    // …so restoring it brings the note back whole.
    const restored = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${source.id}/restore`,
      headers: { cookie },
    });
    expect(restored.statusCode).toBe(200);
    const back = await get(source.id);
    expect(back.trashedAt).toBeNull();
    expect(back.attachments.map((a) => a.id)).toEqual([sourceAtt.id]);
  });

  it('fails, moving nothing, when an attachment cannot be copied', async () => {
    const png = await sharp({
      create: { width: 20, height: 20, channels: 3, background: { r: 10, g: 200, b: 10 } },
    })
      .png()
      .toBuffer();
    const boundary = '----okmergemissing';
    const survivor = await create({ title: 'Keeps its shape', bodyHtml: '<p>before</p>' });
    const source = await create({ title: 'Lost its file' });
    const up = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${source.id}/attachments`,
      headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="g.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        png,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(up.statusCode).toBe(201);
    const [row] = await attachmentsOf(source.id);
    // The bytes vanish from storage (a disk restored without them, say).
    await t.storage.remove('attachments', row!.storageKey);

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('attachment_unavailable');

    // Nothing moved: the source is not trashed and keeps its row, the survivor is as it was.
    const after = await get(source.id);
    expect(after.trashedAt).toBeNull();
    expect(after.attachments).toHaveLength(1);
    const kept = await get(survivor.id);
    expect(kept.bodyHtml).toBe('<p>before</p>');
    expect(kept.attachments).toHaveLength(0);
  });

  it('refuses a merge that would pass the attachment limit, and moves nothing', async () => {
    const survivor = await create({ title: 'Heavy survivor' });
    const source = await create({ title: 'Heavy source' });
    await addBareAttachments(survivor.id, LIMITS.attachmentsPerNoteMax - 5);
    await addBareAttachments(source.id, 6);

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('attachment_limit_reached');

    // Rolled back as one: the source is not in the trash and nothing was copied.
    expect((await get(source.id)).trashedAt).toBeNull();
    expect(await attachmentsOf(survivor.id)).toHaveLength(LIMITS.attachmentsPerNoteMax - 5);
    expect(await attachmentsOf(source.id)).toHaveLength(6);
  });

  it('allows a merge that lands exactly on the attachment limit', async () => {
    const survivor = await create({ title: 'Full survivor' });
    const source = await create({ title: 'Full source' });
    await addBareAttachments(survivor.id, LIMITS.attachmentsPerNoteMax - 5);
    await addBareAttachments(source.id, 5, true);

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(200);
    expect((res.json() as FullNote).attachments).toHaveLength(LIMITS.attachmentsPerNoteMax);
    expect((await get(source.id)).trashedAt).not.toBeNull();
  });

  it('refuses a merged list past the item limit, and moves nothing', async () => {
    const items = (n: number, prefix: string) =>
      Array.from({ length: n }, (_, i) => ({ text: `${prefix} ${i}` }));
    const survivor = await create({
      type: 'list',
      items: items(LIMITS.itemsPerNoteMax - 399, 'a'),
    });
    const source = await create({ type: 'list', items: items(400, 'b') });

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('item_limit_reached');
    expect((await get(source.id)).trashedAt).toBeNull();
    expect((await get(survivor.id)).items).toHaveLength(LIMITS.itemsPerNoteMax - 399);

    // One item fewer fits exactly.
    const fits = await create({ type: 'list', items: items(399, 'c') });
    const ok = await merge([survivor.id, fits.id]);
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as FullNote).items).toHaveLength(LIMITS.itemsPerNoteMax);
  });

  it('refuses to cut a line to an item’s length, and moves nothing', async () => {
    const survivor = await create({ type: 'list', items: [{ text: 'first' }] });
    const source = await create({ bodyHtml: `<p>${'a'.repeat(LIMITS.itemTextMax + 1)}</p>` });
    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('convert_line_too_long');
    expect((await get(source.id)).trashedAt).toBeNull();
    expect((await get(survivor.id)).items).toHaveLength(1);
  });

  it('refuses a merged text note past the body limit, and moves nothing', async () => {
    const half = Math.ceil(LIMITS.noteBodyTextMax / 2) + 100;
    const survivor = await create({ title: 'Long one', bodyHtml: `<p>${'a'.repeat(half)}</p>` });
    const source = await create({ bodyHtml: `<p>${'b'.repeat(half)}</p>` });

    const res = await merge([survivor.id, source.id]);
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain(String(LIMITS.noteBodyTextMax));
    expect((await get(source.id)).trashedAt).toBeNull();
    expect((await get(survivor.id)).bodyHtml).not.toContain('b');
  });

  it('unpins the sources, so the trash does not hold pinned notes', async () => {
    const survivor = await create({ title: 'Survivor' });
    const a = await create({ title: 'Pinned a' });
    const b = await create({ title: 'Pinned b' });
    for (const id of [a.id, b.id]) {
      const pin = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${id}/state`,
        headers: { cookie },
        payload: { pinned: true },
      });
      expect(pin.statusCode).toBe(200);
      expect((await get(id)).pinned).toBe(true);
    }

    expect((await merge([survivor.id, a.id, b.id])).statusCode).toBe(200);
    for (const id of [a.id, b.id]) {
      const source = await get(id);
      expect(source.trashedAt).not.toBeNull();
      expect(source.pinned).toBe(false);
    }
  });
});
