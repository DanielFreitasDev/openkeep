import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FullNote, ItemPatchResult, NoteItem, NoteVersionMeta } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import yauzl from 'yauzl';
import { createDb } from '../../src/db/client.js';
import { migrationsFolder, runMigrations } from '../../src/db/migrate.js';
import { userJobs } from '../../src/db/schema/jobs.js';
import { runExport } from '../../src/modules/import-export/service.js';
import { listNotes } from '../../src/modules/notes/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * COMP-02 (formatting inside list items) and R13 (text and a checklist in one
 * note), end to end through the REST layer: the stored form, the plain
 * projection, conversions, history, copy/merge, the public link, export and
 * import. DECISIONS #71 and #72.
 */
describe('rich list items and mixed notes', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('rich@example.com', 'Rich');
  });
  afterAll(async () => {
    await t.close();
  });

  const api = async <T>(method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
    const res = await t.app.inject({
      method,
      url,
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json() as T;
  };
  const createNote = (payload: object) => api<FullNote>('POST', '/api/notes', payload);
  const getNote = (id: string) => api<FullNote>('GET', `/api/notes/${id}`);
  const patchItem = (noteId: string, itemId: string, patch: object) =>
    api<ItemPatchResult>('PATCH', `/api/notes/${noteId}/items/${itemId}`, patch);
  const convert = (id: string, to: 'text' | 'list', keepText?: boolean) =>
    api<FullNote>('POST', `/api/notes/${id}/convert`, { to, ...(keepText ? { keepText } : {}) });
  const setExtras = (on: boolean) => api('PATCH', '/api/settings', { openkeepExtras: on });

  it('stores the rich form sanitized and canonical, and derives the plain text from it', async () => {
    const note = await createNote({
      type: 'list',
      title: 'Rich',
      items: [
        // Untrusted html: attributes, a script, a link and b/i spellings.
        {
          text: 'ignored',
          html: '<h1 style="color:red" onclick="x()"><b>alpha</b> <a href="javascript:x">b</a><script>alert(1)</script></h1>',
        },
        { text: 'plain' },
        { text: 'x', html: '<p><i>delta</i> <u>u</u></p>' },
      ],
    });
    expect(note.items.map((i) => [i.text, i.html])).toEqual([
      ['alpha b', '<h1><strong>alpha</strong> b</h1>'],
      ['plain', ''],
      ['delta u', '<p><em>delta</em> <u>u</u></p>'],
    ]);

    // A formatted item is found by its words (the FTS reads `text`).
    const found = await api<FullNote[]>('GET', '/api/search?q=alpha');
    expect(found.some((n) => n.id === note.id)).toBe(true);
  });

  it('patches the rich form, keeps it for a same-text or check write, and a plain-text write keeps the block only', async () => {
    const note = await createNote({ type: 'list', items: [{ text: 'zeta' }] });
    const item = note.items[0]!;

    const rich = await patchItem(note.id, item.id, { html: '<h1><em>zeta</em> heading</h1>' });
    expect(rich.item).toMatchObject({
      text: 'zeta heading',
      html: '<h1><em>zeta</em> heading</h1>',
    });

    const ticked = await patchItem(note.id, item.id, { checked: true, text: 'zeta heading' });
    expect(ticked.item).toMatchObject({ checked: true, html: '<h1><em>zeta</em> heading</h1>' });

    // The MCP, an old client or a plain API caller sends text only.
    const retexted = await patchItem(note.id, item.id, { text: 'zeta 2' });
    expect(retexted.item).toMatchObject({ text: 'zeta 2', html: '<h1>zeta 2</h1>' });

    const tooLong = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${note.id}/items/${item.id}`,
      headers: { cookie },
      payload: { html: `<p><strong>${'x'.repeat(1001)}</strong></p>` },
    });
    expect(tooLong.statusCode).toBe(400);
  });

  it('converts list → text into paragraphs and headings with their marks, checked items last (Keep)', async () => {
    const note = await createNote({
      type: 'list',
      title: 'Convert',
      items: [
        { text: 'alpha', html: '<p><strong>alpha</strong></p>' },
        { text: 'eta', html: '<h1>eta</h1>', checked: true },
        { text: 'delta ', html: '<p><em>delta </em></p>', indent: 1 },
        { text: 'zeta', html: '<h1>zeta</h1>' },
      ],
    });
    const text = await convert(note.id, 'text');
    expect(text.type).toBe('text');
    expect(text.items).toEqual([]);
    expect(text.bodyHtml).toBe(
      '<p><strong>alpha</strong></p><p><em>delta </em></p><h1>zeta</h1><h1>eta</h1>',
    );

    // And back: every paragraph or heading is an unchecked item with its marks.
    const list = await convert(note.id, 'list');
    expect(list.bodyHtml).toBe('');
    expect(list.items.map((i) => [i.text, i.html, i.checked, i.indent])).toEqual([
      ['alpha', '<p><strong>alpha</strong></p>', false, 0],
      ['delta ', '<p><em>delta </em></p>', false, 0],
      ['zeta', '<h1>zeta</h1>', false, 0],
      ['eta', '<h1>eta</h1>', false, 0],
    ]);
  });

  it('with extras on, list → text keeps the structure as bullets with inline marks', async () => {
    await setExtras(true);
    try {
      const note = await createNote({
        type: 'list',
        items: [
          { text: 'a', html: '<p><strong>a</strong></p>' },
          { text: 'b', indent: 1 },
        ],
      });
      const text = await convert(note.id, 'text');
      expect(text.bodyHtml).toBe('<ul><li><strong>a</strong><ul><li>b</li></ul></li></ul>');
      const back = await convert(note.id, 'list');
      expect(back.items.map((i) => [i.text, i.html, i.indent])).toEqual([
        ['a', '<p><strong>a</strong></p>', 0],
        ['b', '', 1],
      ]);
    } finally {
      await setExtras(false);
    }
  });

  describe('mixed notes (R13)', () => {
    it('adds a checklist under a text note, keeping the text', async () => {
      const note = await createNote({ title: 'Trip', bodyHtml: '<p>Pack <em>light</em>.</p>' });
      const mixed = await convert(note.id, 'list', true);
      expect(mixed.type).toBe('list');
      expect(mixed.bodyHtml).toBe('<p>Pack <em>light</em>.</p>');
      expect(mixed.items).toEqual([]);

      const added = await api<NoteItem>('POST', `/api/notes/${note.id}/items`, {
        text: 'socks',
        html: '<p><u>socks</u></p>',
      });
      expect(added.html).toBe('<p><u>socks</u></p>');

      // Both halves edit independently, and search finds either.
      await api('PATCH', `/api/notes/${note.id}`, { bodyHtml: '<p>Pack <em>light</em>!</p>' });
      const read = await getNote(note.id);
      expect(read.bodyHtml).toBe('<p>Pack <em>light</em>!</p>');
      expect(read.items.map((i) => i.text)).toEqual(['socks']);
      for (const q of ['light', 'socks']) {
        const hits = await api<FullNote[]>('GET', `/api/search?q=${q}`);
        expect(
          hits.some((n) => n.id === note.id),
          q,
        ).toBe(true);
      }
    });

    it('Hide checkboxes folds the checklist into the text, after it', async () => {
      const note = await createNote({
        type: 'list',
        bodyHtml: '<p>Intro</p>',
        items: [{ text: 'one', html: '<h2>one</h2>' }, { text: 'two' }],
      });
      expect(note.bodyHtml).toBe('<p>Intro</p>');
      const text = await convert(note.id, 'text');
      expect(text.bodyHtml).toBe('<p>Intro</p><h2>one</h2><p>two</p>');
    });

    it('version history keeps both halves and the formatting, and restores them', async () => {
      const note = await createNote({
        type: 'list',
        title: 'History',
        bodyHtml: '<p>Before <strong>text</strong></p>',
        items: [{ text: 'item', html: '<h1><u>item</u></h1>', checked: true }],
      });
      // A forced snapshot of the current state, then a change.
      const text = await convert(note.id, 'text');
      expect(text.bodyHtml).toContain('<h1><u>item</u></h1>');
      const versions = await api<NoteVersionMeta[]>('GET', `/api/notes/${note.id}/versions`);
      expect(versions.length).toBeGreaterThan(0);
      const restored = await api<FullNote>(
        'POST',
        `/api/notes/${note.id}/versions/${versions[0]!.id}/restore`,
      );
      expect(restored.type).toBe('list');
      expect(restored.bodyHtml).toBe('<p>Before <strong>text</strong></p>');
      expect(restored.items.map((i) => [i.text, i.html, i.checked])).toEqual([
        ['item', '<h1><u>item</u></h1>', true],
      ]);

      const download = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${note.id}/versions/${versions[0]!.id}/download`,
        headers: { cookie },
      });
      expect(download.body).toBe('# History\n\nBefore **text**\n\n- [x] # <u>item</u>\n');
    });

    it('copy keeps both halves and the formatting', async () => {
      const note = await createNote({
        type: 'list',
        bodyHtml: '<p>Copy me</p>',
        items: [{ text: 'b', html: '<p><strong>b</strong></p>' }],
      });
      const copy = await api<FullNote>('POST', `/api/notes/${note.id}/copy`);
      expect(copy.bodyHtml).toBe('<p>Copy me</p>');
      expect(copy.items.map((i) => i.html)).toEqual(['<p><strong>b</strong></p>']);
    });

    it('merge into a list keeps its text and folds text and items in, formatting included', async () => {
      const target = await createNote({
        type: 'list',
        bodyHtml: '<p>Target text</p>',
        items: [{ text: 't1' }],
      });
      const prose = await createNote({ bodyHtml: '<h1>Heading</h1><p><em>para</em></p>' });
      const mixed = await createNote({
        type: 'list',
        bodyHtml: '<p>mixed text</p>',
        items: [{ text: 'm1', html: '<p><u>m1</u></p>', checked: true }],
      });
      const merged = await api<FullNote>('POST', '/api/notes/merge', {
        noteIds: [target.id, prose.id, mixed.id],
      });
      expect(merged.bodyHtml).toBe('<p>Target text</p>');
      expect(merged.items.map((i) => [i.text, i.html, i.checked])).toEqual([
        ['t1', '', false],
        ['Heading', '<h1>Heading</h1>', false],
        ['para', '<p><em>para</em></p>', false],
        ['mixed text', '', false],
        ['m1', '<p><u>m1</u></p>', true],
      ]);
    });

    it('the public link shows both halves and the formatting', async () => {
      const note = await createNote({
        type: 'list',
        bodyHtml: '<p>Public text</p>',
        items: [{ text: 'p', html: '<h2>p</h2>' }],
      });
      const link = await api<{ url: string }>('POST', `/api/notes/${note.id}/share-link`, {
        expiresInDays: null,
      });
      const res = await t.app.inject({
        method: 'GET',
        url: `/api/public/notes/${new URL(link.url).pathname.slice(3)}`,
      });
      expect(res.json()).toMatchObject({
        bodyHtml: '<p>Public text</p>',
        items: [{ text: 'p', html: '<h2>p</h2>' }],
      });
    });
  });

  it('export writes notes.json in full and markdown that imports back to the same note', async () => {
    const note = await createNote({
      type: 'list',
      title: 'Round trip',
      bodyHtml: '<p>Above the list</p>',
      items: [
        { text: 'alpha b', html: '<p><strong>alpha</strong> b</p>' },
        { text: 'delta', html: '<p><em>delta</em></p>', indent: 1 },
        { text: 'zeta', html: '<h1>zeta</h1>', checked: true },
        { text: 'eta', html: '<h2><u>eta</u></h2>' },
      ],
    });
    const { jobId } = await api<{ jobId: string }>('POST', '/api/export');
    await runExport(t.db, t.storage, jobId);
    const [job] = await t.db.select().from(userJobs).where(eq(userJobs.id, jobId));
    const entries = await readZip(t.storage.scratchPath(job!.fileKey!));

    const exported = (JSON.parse(entries.get('notes.json') ?? '[]') as FullNote[]).find(
      (n) => n.id === note.id,
    );
    expect(exported?.bodyHtml).toBe('<p>Above the list</p>');
    expect(exported?.items.map((i) => i.html)).toEqual(note.items.map((i) => i.html));

    const [, markdown] = [...entries].find(([name]) => name.includes('Round trip')) ?? [];
    expect(markdown).toContain(
      'Above the list\n\n- [ ] **alpha** b\n  - [ ] *delta*\n- [x] # zeta\n- [ ] ## <u>eta</u>\n',
    );

    const boundary = '----okrich';
    const imported = await t.app.inject({
      method: 'POST',
      url: '/api/import/markdown',
      headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="rt.md"\r\n` +
          `Content-Type: text/markdown\r\n\r\n${markdown}\r\n--${boundary}--\r\n`,
      ),
    });
    expect(imported.json()).toEqual({ imported: 1, skipped: 0 });
    const all = await api<FullNote[]>('GET', '/api/notes');
    const back = all.find((n) => n.title === 'Round trip' && n.id !== note.id);
    expect(back?.type).toBe('list');
    expect(back?.bodyHtml).toBe(note.bodyHtml);
    expect(back?.items.map((i) => [i.text, i.html, i.checked, i.indent])).toEqual(
      note.items.map((i) => [i.text, i.html, i.checked, i.indent]),
    );
  });
});

/** Every entry of a zip, as text. */
function readZip(file: string): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    const found = new Map<string, string>();
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(err);
      zip.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName.startsWith('attachments/')) return zip.readEntry();
        zip.openReadStream(entry, (streamErr, stream) => {
          if (streamErr || !stream) return zip.readEntry();
          const chunks: Buffer[] = [];
          stream.on('data', (c: Buffer) => chunks.push(c));
          stream.on('end', () => {
            found.set(entry.fileName, Buffer.concat(chunks).toString('utf8'));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => resolve(found));
      zip.readEntry();
    });
  });
}

/** The migration that added the rich form, on a database an older release left behind. */
describe('migration 0035: rich list items on existing data', () => {
  const FIRST = '0035_rich-list-items';
  let client: pg.Client;
  let dbUrl: string;

  beforeAll(async () => {
    const adminUrl = inject('adminDbUrl');
    const dbName = `m_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const url = new URL(adminUrl);
    url.pathname = `/${dbName}`;
    dbUrl = url.toString();

    // The migrations folder as the previous release shipped it.
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'openkeep-pre-rich-'));
    fs.cpSync(migrationsFolder(), target, { recursive: true });
    const journalPath = path.join(target, 'meta', '_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as {
      entries: { tag: string }[];
    };
    const cut = journal.entries.findIndex((e) => e.tag === FIRST);
    expect(cut).toBeGreaterThan(0);
    journal.entries = journal.entries.slice(0, cut);
    fs.writeFileSync(journalPath, JSON.stringify(journal));
    await runMigrations(dbUrl, target);

    client = new pg.Client({ connectionString: dbUrl });
    await client.connect();
    await client.query(
      `INSERT INTO "user" (id, name, email, email_verified) VALUES ('u1', 'Old', 'old@example.com', true)`,
    );
    await client.query(
      `INSERT INTO notes (id, owner_id, type, title) VALUES ('00000000-0000-7000-8000-000000000001', 'u1', 'list', 'Old list')`,
    );
    await client.query(
      `INSERT INTO note_members (note_id, user_id, role, position)
       VALUES ('00000000-0000-7000-8000-000000000001', 'u1', 'owner', 'a0')`,
    );
    await client.query(
      `INSERT INTO note_items (note_id, text, checked, indent, position)
       VALUES ('00000000-0000-7000-8000-000000000001', 'milk', false, 0, 'a0'),
              ('00000000-0000-7000-8000-000000000001', 'eggs', true, 1, 'a1')`,
    );

    await runMigrations(dbUrl);
  });

  afterAll(async () => {
    await client?.end();
  });

  it('gives every existing item an empty rich form, so it stays a plain item', async () => {
    const { rows } = await client.query(
      'SELECT text, html, checked, indent FROM note_items ORDER BY position',
    );
    expect(rows).toEqual([
      { text: 'milk', html: '', checked: false, indent: 0 },
      { text: 'eggs', html: '', checked: true, indent: 1 },
    ]);
    // The plain projection still drives search.
    const { rows: hits } = await client.query(
      `SELECT text FROM note_items WHERE search_tsv @@ to_tsquery('openkeep', 'milk:*')`,
    );
    expect(hits).toEqual([{ text: 'milk' }]);
  });

  it('refuses a rich form past the cap', async () => {
    await expect(
      client.query(
        `INSERT INTO note_items (note_id, text, html, position)
         VALUES ('00000000-0000-7000-8000-000000000001', 'x', repeat('x', 32001), 'a2')`,
      ),
    ).rejects.toThrow(/note_items_html_len_check/);
  });

  it('the app reads the old rows unchanged: plain items with their text', async () => {
    const { db, pool } = createDb(dbUrl);
    try {
      const [note] = await listNotes(db, 'u1');
      expect(note?.type).toBe('list');
      expect(note?.items.map((i) => [i.text, i.html, i.checked, i.indent])).toEqual([
        ['milk', '', false, 0],
        ['eggs', '', true, 1],
      ]);
    } finally {
      await pool.end();
    }
  });
});
