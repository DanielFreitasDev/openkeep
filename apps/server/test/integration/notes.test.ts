import { type FullNote, LIMITS, type NoteVersionMeta, newId } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { user } from '../../src/db/schema/auth.js';
import { noteMembers, notes, noteVersions } from '../../src/db/schema/notes.js';
import { purgeExpiredTrash } from '../../src/modules/notes/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('notes core', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('owner@example.com', 'Owner');
  });
  afterAll(async () => {
    await t.close();
  });

  const create = async (body: Record<string, unknown> = {}) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: body,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  it('creates a note with sanitized content and top position', async () => {
    const a = await create({ title: 'First', bodyHtml: '<p>alpha</p>' });
    expect(a.title).toBe('First');
    expect(a.bodyHtml).toBe('<p>alpha</p>');
    expect(a.role).toBe('owner');
    expect(a.pinned).toBe(false);

    const b = await create({ title: 'Second', bodyHtml: '<p>beta <script>x</script>ok</p>' });
    expect(b.bodyHtml).not.toContain('script');

    // Newest first (smaller position sorts first).
    expect(b.position < a.position).toBe(true);
  });

  it('accepts a client-generated uuidv7 id and rejects duplicates', async () => {
    const id = '01890000-0000-7000-8000-00000000aaaa';
    const created = await create({ id, title: 'Client id' });
    expect(created.id).toBe(id);

    const dup = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { id, title: 'Dup' },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('detects links from body text', async () => {
    const n = await create({ bodyHtml: '<p>see https://example.com</p>' });
    expect(n.hasLinks).toBe(true);
  });

  it('GET /api/notes/:id returns the full note to members only', async () => {
    const n = await create({ title: 'Single', bodyHtml: '<p>read me</p>' });

    const mine = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${n.id}`,
      headers: { cookie },
    });
    expect(mine.statusCode).toBe(200);
    expect((mine.json() as FullNote).title).toBe('Single');

    // Non-member: same 404 as a missing note (no existence oracle).
    const strangerCookie = await t.signUp('stranger@example.com', 'Stranger');
    const stranger = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${n.id}`,
      headers: { cookie: strangerCookie },
    });
    expect(stranger.statusCode).toBe(404);

    // Collaborator: 200 with their per-user state.
    const collabEmail = 'single-collab@example.com';
    const collabCookie = await t.signUp(collabEmail, 'Collab');
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${n.id}/collaborators`,
      headers: { cookie },
      payload: { email: collabEmail },
    });
    expect(invite.statusCode).toBe(201);
    const asCollab = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${n.id}`,
      headers: { cookie: collabCookie },
    });
    expect(asCollab.statusCode).toBe(200);
    expect((asCollab.json() as FullNote).role).toBe('collaborator');

    // Via PAT bearer auth.
    const tokenRes = await t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      headers: { cookie },
      payload: { name: 'notes-single' },
    });
    expect(tokenRes.statusCode).toBe(201);
    const viaPat = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${n.id}`,
      headers: { authorization: `Bearer ${tokenRes.json().token}` },
    });
    expect(viaPat.statusCode).toBe(200);
    expect((viaPat.json() as FullNote).id).toBe(n.id);
  });

  it('patches content with LWW semantics and returns canonical html', async () => {
    const n = await create({ title: 'Patch me' });
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${n.id}`,
      headers: { cookie },
      payload: { bodyHtml: '<p onclick="x()">clean<div>ish</div></p>' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.bodyHtml).not.toContain('onclick');
    expect(body.bodyHtml).not.toContain('div');
    expect(body.title).toBe('Patch me');
  });

  it('patches per-user state (pin, color, position)', async () => {
    const n = await create({ title: 'State' });
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${n.id}/state`,
      headers: { cookie },
      payload: { pinned: true, color: 'coral', position: 'zzz' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ pinned: true, color: 'coral', position: 'zzz' });
  });

  it('puts a note that changes section on top of it, unless told where', async () => {
    const [first, second] = [await create({ title: 'First' }), await create({ title: 'Second' })];
    const top = async () => {
      const res = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
      return (res.json() as FullNote[]).map((n) => n.position).sort()[0]!;
    };
    const state = async (id: string, payload: Record<string, unknown>) => {
      const url = `/api/notes/${id}/state`;
      const res = await t.app.inject({ method: 'PATCH', url, headers: { cookie }, payload });
      return res.json().position as string;
    };
    expect(await top()).toBe(second.position);

    for (const change of [
      { pinned: true },
      { pinned: false },
      { archived: true },
      { archived: false },
    ]) {
      const before = await top();
      const position = await state(first.id, change);
      expect(position < before, JSON.stringify(change)).toBe(true);
      expect(await top()).toBe(position);
      // Said again, it changes nothing.
      expect(await state(first.id, change)).toBe(position);
      expect(await state(second.id, { color: 'mint' })).toBe(second.position);
      await state(second.id, { pinned: true });
      await state(second.id, { pinned: false, position: second.position });
    }

    // An Undo says where it was; the archive an Undo gives back too.
    expect(await state(first.id, { pinned: true, position: first.position })).toBe(first.position);

    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${first.id}/trash`,
      headers: { cookie },
    });
    const before = await top();
    const back = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${first.id}/restore`,
      headers: { cookie },
    });
    expect((back.json() as FullNote).position < before).toBe(true);
  });

  it('gives each of the notes that move at once a place of its own', async () => {
    const notes = await Promise.all(
      Array.from({ length: 12 }, (_, i) => create({ title: `At once ${i}` })),
    );
    const archived = await Promise.all(
      notes.map(({ id }) =>
        t.app.inject({
          method: 'PATCH',
          url: `/api/notes/${id}/state`,
          headers: { cookie },
          payload: { archived: true },
        }),
      ),
    );
    expect(new Set(notes.map((n) => n.position)).size).toBe(12);
    expect(new Set(archived.map((res) => res.json().position)).size).toBe(12);
  });

  it('keeps the completed items folded, from the start or from then on', async () => {
    const list = { type: 'list', items: [{ text: 'milk', checked: true }] };
    expect((await create(list)).completedCollapsed).toBe(false);
    const n = await create({ ...list, completedCollapsed: true });
    expect(n.completedCollapsed).toBe(true);
    const unfold = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${n.id}/state`,
      headers: { cookie },
      payload: { completedCollapsed: false },
    });
    expect(unfold.json()).toMatchObject({ completedCollapsed: false });
  });

  it('rejects invalid colors', async () => {
    const n = await create({});
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${n.id}/state`,
      headers: { cookie },
      payload: { color: 'magenta' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation_failed');
  });

  describe('trash lifecycle', () => {
    it('trash → read-only → restore → editable again', async () => {
      const n = await create({ title: 'Trash me', pinned: true });
      await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}/state`,
        headers: { cookie },
        payload: { pinned: true },
      });

      const trash = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/trash`,
        headers: { cookie },
      });
      expect(trash.statusCode).toBe(200);
      const trashed = trash.json() as FullNote;
      expect(trashed.trashedAt).not.toBeNull();
      expect(trashed.pinned).toBe(false); // trashing unpins (Keep parity)

      const edit = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
        payload: { title: 'nope' },
      });
      expect(edit.statusCode).toBe(409);
      expect(edit.json().code).toBe('note_trashed');

      const stateEdit = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}/state`,
        headers: { cookie },
        payload: { color: 'mint' },
      });
      expect(stateEdit.statusCode).toBe(409);

      // Folding the completed items is a way to look at the note, not an edit.
      const fold = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}/state`,
        headers: { cookie },
        payload: { completedCollapsed: true },
      });
      expect(fold.statusCode).toBe(200);
      expect(fold.json()).toMatchObject({ completedCollapsed: true });

      const restore = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/restore`,
        headers: { cookie },
      });
      expect(restore.statusCode).toBe(200);
      expect((restore.json() as FullNote).trashedAt).toBeNull();

      const edit2 = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
        payload: { title: 'yes' },
      });
      expect(edit2.statusCode).toBe(200);
    });

    it('delete forever requires the note to be trashed first', async () => {
      const n = await create({ title: 'Delete me' });
      const early = await t.app.inject({
        method: 'DELETE',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
      });
      expect(early.statusCode).toBe(409);

      await t.app.inject({ method: 'POST', url: `/api/notes/${n.id}/trash`, headers: { cookie } });
      const del = await t.app.inject({
        method: 'DELETE',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
      });
      expect(del.statusCode).toBe(204);

      const gone = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
        payload: { title: 'x' },
      });
      expect(gone.statusCode).toBe(404);
    });

    it('empty trash deletes only my trashed notes', async () => {
      const keep = await create({ title: 'Keep' });
      const toss = await create({ title: 'Toss' });
      await t.app.inject({
        method: 'POST',
        url: `/api/notes/${toss.id}/trash`,
        headers: { cookie },
      });

      const res = await t.app.inject({
        method: 'POST',
        url: '/api/notes/trash/empty',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().deleted).toBeGreaterThanOrEqual(1);

      const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
      const ids = (list.json() as FullNote[]).map((x) => x.id);
      expect(ids).toContain(keep.id);
      expect(ids).not.toContain(toss.id);
    });

    it('empty trash leaves what the person had not seen in it, and what was put back', async () => {
      const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
        t.app.inject({ method, url, headers: { cookie }, ...(payload && { payload }) });
      const [seen, back, later] = [
        await create({ title: 'Seen' }),
        await create({ title: 'Put back' }),
        await create({ title: 'Thrown away since' }),
      ];
      for (const { id } of [seen, back, later]) await call('POST', `/api/notes/${id}/trash`);
      await call('POST', `/api/notes/${back.id}/restore`);
      const res = await call('POST', '/api/notes/trash/empty', { ids: [seen.id, back.id] });
      expect(res.json()).toEqual({ deleted: 1 });
      const left = ((await call('GET', '/api/notes')).json() as FullNote[]).map((n) => n.title);
      expect(left).toEqual(expect.arrayContaining(['Put back', 'Thrown away since']));
      expect(left).not.toContain('Seen');
    });

    it('purge job hard-deletes notes older than 7 days in trash', async () => {
      const n = await create({ title: 'Old trash' });
      await t.app.inject({ method: 'POST', url: `/api/notes/${n.id}/trash`, headers: { cookie } });
      const eightDaysHence = new Date(Date.now() + 8 * 24 * 3600 * 1000);
      const purged = await purgeExpiredTrash(t.db, eightDaysHence);
      expect(purged).toBeGreaterThanOrEqual(1);
      const row = await t.db.select().from(notes).where(eq(notes.id, n.id));
      expect(row).toHaveLength(0);
    });

    // TRASH_RETENTION_DAYS moves the cutoff; the same note is spared or taken
    // depending only on the window the instance configured.
    it('honours a custom retention window', async () => {
      const n = await create({ title: 'Long-lived trash' });
      await t.app.inject({ method: 'POST', url: `/api/notes/${n.id}/trash`, headers: { cookie } });
      const eightDaysHence = new Date(Date.now() + 8 * 24 * 3600 * 1000);

      expect(await purgeExpiredTrash(t.db, eightDaysHence, undefined, 30)).toBe(0);
      expect(await t.db.select().from(notes).where(eq(notes.id, n.id))).toHaveLength(1);

      expect(await purgeExpiredTrash(t.db, eightDaysHence, undefined, 1)).toBeGreaterThanOrEqual(1);
      expect(await t.db.select().from(notes).where(eq(notes.id, n.id))).toHaveLength(0);
    });
  });

  describe('copy & convert', () => {
    it('copy clones content/color, resets pin, owner is the caller', async () => {
      const n = await create({ title: 'Original', bodyHtml: '<p>body</p>' });
      await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}/state`,
        headers: { cookie },
        payload: { pinned: true, color: 'sage' },
      });

      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/copy`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(201);
      const copy = res.json() as FullNote;
      expect(copy.id).not.toBe(n.id);
      expect(copy.title).toBe('Original');
      expect(copy.color).toBe('sage');
      expect(copy.pinned).toBe(false);
      expect(copy.role).toBe('owner');
    });

    const convert = async (id: string, to: 'text' | 'list') => {
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${id}/convert`,
        headers: { cookie },
        payload: { to },
      });
      expect(res.statusCode).toBe(200);
      return res.json() as FullNote;
    };

    it('converts text → list (lines become items) and back to plain lines, ticked items last', async () => {
      const n = await create({
        title: 'Groceries',
        bodyHtml: '<p>milk</p><p>bread</p><p>eggs</p><p></p>',
      });

      const list = await convert(n.id, 'list');
      expect(list.type).toBe('list');
      expect(list.items.map((i) => i.text)).toEqual(['milk', 'bread', 'eggs']);
      expect(list.bodyHtml).toBe('');

      const milk = list.items[0]!;
      const tick = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}/items/${milk.id}`,
        headers: { cookie },
        payload: { checked: true },
      });
      expect(tick.statusCode).toBe(200);

      // Keep: no bullets, one line per item in the order the list shows them.
      const text = await convert(n.id, 'text');
      expect(text.type).toBe('text');
      expect(text.items).toHaveLength(0);
      expect(text.bodyHtml).toBe('<p>bread</p><p>eggs</p><p>milk</p>');

      const again = await convert(n.id, 'list');
      expect(again.items.map((i) => i.text)).toEqual(['bread', 'eggs', 'milk']);
    });

    it('gives the items the ids the device chose, so what is typed meanwhile finds them', async () => {
      const n = await create({ bodyHtml: '<p>milk</p><p>bread</p>' });
      const lines = ['milk', 'bread'].map((text) => ({ id: newId(), text }));
      const send = (id: string) =>
        t.app.inject({
          method: 'POST',
          url: `/api/notes/${id}/convert`,
          headers: { cookie },
          payload: { to: 'list', lines },
        });
      const items = async (id: string) =>
        ((await send(id)).json() as FullNote).items.map(({ id, text }) => ({ id, text }));
      expect(await items(n.id)).toEqual(lines);
      // Sent again after a lost answer: the note is a list already.
      expect(await items(n.id)).toEqual(lines);

      // An id another note has is refused, and nothing moves.
      const other = await create({ bodyHtml: '<p>eggs</p>' });
      const taken = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${other.id}/convert`,
        headers: { cookie },
        payload: { to: 'list', lines: [{ ...lines[0], text: 'eggs' }] },
      });
      expect(taken.statusCode).toBe(409);
      const kept = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${other.id}`,
        headers: { cookie },
      });
      expect(kept.json()).toMatchObject({ type: 'text', bodyHtml: '<p>eggs</p>' });
    });

    it('finds the items by what they say when the text has changed meanwhile', async () => {
      const n = await create({ bodyHtml: '<p>jam</p><p>milk</p><p>bread</p>' });
      const lines = ['milk', 'bread'].map((text) => ({ id: newId(), text }));
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/convert`,
        headers: { cookie },
        payload: { to: 'list', lines },
      });
      const { items } = res.json() as FullNote;
      expect(items.map((i) => i.text)).toEqual(['jam', 'milk', 'bread']);
      expect(items.slice(1).map(({ id, text }) => ({ id, text }))).toEqual(lines);
    });

    it('puts back what the note held before, ticks and sub-items included', async () => {
      const n = await create({
        type: 'list',
        bodyHtml: '<p>For the week</p>',
        items: [
          { text: 'milk', checked: false, indent: 0 },
          { text: 'skimmed', html: '<p><em>skimmed</em></p>', checked: true, indent: 1 },
          { text: '', checked: false, indent: 0 },
        ],
      });
      const convert = async (payload: Record<string, unknown>) =>
        (
          await t.app.inject({
            method: 'POST',
            url: `/api/notes/${n.id}/convert`,
            headers: { cookie },
            payload,
          })
        ).json() as FullNote;
      const read = (note: FullNote) => ({
        type: note.type,
        bodyHtml: note.bodyHtml,
        items: note.items.map((i) => [i.id, i.text, i.html, i.checked, i.indent]),
      });

      const text = await convert({ to: 'text' });
      expect(text).toMatchObject({ type: 'text', items: [] });
      const list = await convert({ to: 'list', back: { bodyHtml: n.bodyHtml, items: n.items } });
      expect(read(list)).toEqual(read(n));

      // And the text exactly as it was, not as the list would write it.
      const again = await convert({ to: 'text', back: { bodyHtml: '<p>milk</p><p></p>' } });
      expect(again).toMatchObject({ type: 'text', bodyHtml: '<p>milk</p><p></p>', items: [] });
    });

    it('refuses to cut a note to make it fit, and leaves it as it was', async () => {
      const refused = async (id: string, to: 'text' | 'list') => {
        const res = await t.app.inject({
          method: 'POST',
          url: `/api/notes/${id}/convert`,
          headers: { cookie },
          payload: { to },
        });
        expect(res.statusCode).toBe(409);
        const kept = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${id}`,
          headers: { cookie },
        });
        return { code: res.json().code as string, note: kept.json() as FullNote };
      };
      const lines = (n: number, text = 'x') => `<p>${text}</p>`.repeat(n);

      const long = await create({ bodyHtml: `<p>${'a'.repeat(LIMITS.itemTextMax + 1)}</p>` });
      expect(await refused(long.id, 'list')).toMatchObject({
        code: 'convert_line_too_long',
        note: { type: 'text', bodyHtml: long.bodyHtml, items: [] },
      });

      const many = await create({ bodyHtml: lines(LIMITS.itemsPerNoteMax + 1) });
      const first = await refused(many.id, 'list');
      expect(first.code).toBe('convert_too_many_lines');
      expect(first.note).toMatchObject({ type: 'text', bodyHtml: many.bodyHtml, items: [] });

      const items = Array.from({ length: 21 }, (_, i) => ({
        text: `${i}${'b'.repeat(LIMITS.itemTextMax - 2)}`,
      }));
      const list = await create({ type: 'list', items });
      const third = await refused(list.id, 'text');
      expect(third.code).toBe('convert_list_too_long');
      expect(third.note.type).toBe('list');
      expect(third.note.items.map((i) => i.text)).toEqual(items.map((i) => i.text));

      // What just fits goes through whole.
      const fits = await create({
        bodyHtml: `<p>${'c'.repeat(LIMITS.itemTextMax)}</p>${lines(LIMITS.itemsPerNoteMax - 1)}`,
      });
      const converted = await convert(fits.id, 'list');
      expect(converted.items).toHaveLength(LIMITS.itemsPerNoteMax);
      expect(converted.items[0]?.text).toHaveLength(LIMITS.itemTextMax);
    });

    it('with OpenKeep extras on, keeps the items as a bullet list the body can hold', async () => {
      const prefs = await t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie },
        payload: { openkeepExtras: true },
      });
      expect(prefs.statusCode).toBe(200);
      const n = await create({ title: 'Groceries', bodyHtml: '<p>milk</p><p>bread</p><p></p>' });
      await convert(n.id, 'list');
      const text = await convert(n.id, 'text');
      // Items come back as a bullet list, and converting again reads the
      // markers back as items.
      expect(text.bodyHtml).toBe('<ul><li>milk</li><li>bread</li></ul>');
      const again = await convert(n.id, 'list');
      expect(again.items.map((i) => i.text)).toEqual(['milk', 'bread']);
      await t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        headers: { cookie },
        payload: { openkeepExtras: false },
      });
    });
  });

  describe('versions', () => {
    it('captures a session-boundary snapshot and restores it', async () => {
      const n = await create({ title: 'V1', bodyHtml: '<p>first</p>' });

      // Age the note so the next edit crosses the session boundary.
      await t.db
        .update(notes)
        .set({ updatedAt: new Date(Date.now() - 11 * 60 * 1000) })
        .where(eq(notes.id, n.id));

      await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${n.id}`,
        headers: { cookie },
        payload: { title: 'V2', bodyHtml: '<p>second</p>' },
      });

      const versions = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions`,
        headers: { cookie },
      });
      expect(versions.statusCode).toBe(200);
      const metas = versions.json();
      expect(metas.length).toBe(1);

      const download = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions/${metas[0].id}/download`,
        headers: { cookie },
      });
      expect(download.statusCode).toBe(200);
      expect(download.headers['content-type']).toContain('text/markdown');
      expect(download.body).toContain('V1');
      expect(download.body).toContain('first');

      const restore = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/versions/${metas[0].id}/restore`,
        headers: { cookie },
      });
      expect(restore.statusCode).toBe(200);
      const restored = restore.json() as FullNote;
      expect(restored.title).toBe('V1');
      expect(restored.bodyHtml).toContain('first');

      // Restoring snapshotted the pre-restore state too.
      const after = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions`,
        headers: { cookie },
      });
      expect(after.json().length).toBe(2);
    });

    it('captures the original state on the first edit of a fresh note', async () => {
      const n = await create({ title: 'Fresh', bodyHtml: '<p>original</p>' });
      const versions = async () => {
        const res = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${n.id}/versions`,
          headers: { cookie },
        });
        return res.json() as { id: string; createdAt: string }[];
      };
      const patch = (payload: Record<string, unknown>) =>
        t.app.inject({ method: 'PATCH', url: `/api/notes/${n.id}`, headers: { cookie }, payload });

      expect(await versions()).toHaveLength(0);

      // No aging: the very first edit still preserves the note as created.
      await patch({ bodyHtml: '<p>original edited</p>' });
      const first = await versions();
      expect(first).toHaveLength(1);

      const download = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions/${first[0]!.id}/download`,
        headers: { cookie },
      });
      expect(download.body).toContain('original');

      // Same session: keystroke-level autosaves do not pile up.
      await patch({ bodyHtml: '<p>original edited more</p>' });
      expect(await versions()).toHaveLength(1);

      // A later session gets its own entry.
      await t.db
        .update(notes)
        .set({ updatedAt: new Date(Date.now() - 60 * 1000) })
        .where(eq(notes.id, n.id));
      await patch({ bodyHtml: '<p>next session</p>' });
      expect(await versions()).toHaveLength(2);

      // Idle sessions that leave the content untouched add nothing new.
      for (let i = 0; i < 2; i++) {
        await t.db
          .update(notes)
          .set({ updatedAt: new Date(Date.now() - 60 * 1000) })
          .where(eq(notes.id, n.id));
        await patch({ bodyHtml: '<p>next session</p>' });
      }
      expect(await versions()).toHaveLength(3);
    });

    it('files a version under who wrote it and when, not under who edited next', async () => {
      const history = async (id: string, query = '') => {
        const res = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${id}/versions${query}`,
          headers: { cookie },
        });
        expect(res.statusCode).toBe(200);
        return res.json() as NoteVersionMeta[];
      };
      const written = (v: NoteVersionMeta) => [v.createdByName, v.createdAt];

      const ana = await t.signUp('ana@example.com', 'Ana');
      const mine = await create({ title: 'Trip', bodyHtml: '<p>mine</p>' });
      const shared = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${mine.id}/collaborators`,
        headers: { cookie },
        payload: { email: 'ana@example.com' },
      });
      expect(shared.statusCode).toBeLessThan(300);
      const edit = async (as: string, text: string) => {
        const res = await t.app.inject({
          method: 'PATCH',
          url: `/api/notes/${mine.id}`,
          headers: { cookie: as },
          payload: { bodyHtml: `<p>${text}</p>` },
        });
        expect(res.statusCode).toBe(200);
        return res.json() as FullNote;
      };

      // Untouched so far: only the note as it is now.
      const [now, ...before] = await history(mine.id, '?current=true');
      expect(now).toMatchObject({ id: mine.id, current: true });
      expect(written(now!)).toEqual(['Owner', mine.updatedAt]);
      expect(before).toEqual([]);

      const hers = await edit(ana, 'hers');
      // To take the note out of a "Things" category is no edit of it.
      const out = await t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${mine.id}`,
        headers: { cookie },
        payload: { hiddenThings: ['TRAVEL'] },
      });
      expect(out.json()).toMatchObject({ hiddenThings: ['TRAVEL'], updatedAt: hers.updatedAt });
      const again = await edit(cookie, 'mine again');
      expect((await history(mine.id)).map(written)).toEqual([
        ['Ana', hers.updatedAt],
        ['Owner', mine.updatedAt],
      ]);
      expect((await history(mine.id, '?current=true')).map(written)).toEqual([
        ['Owner', again.updatedAt],
        ['Ana', hers.updatedAt],
        ['Owner', mine.updatedAt],
      ]);

      // What someone wrote outlives their account, without their name.
      await t.db.delete(user).where(eq(user.email, 'ana@example.com'));
      expect((await history(mine.id))[0]).toMatchObject({
        createdBy: null,
        createdByName: null,
        createdAt: hers.updatedAt,
      });
    });

    it('lists a version equal to the note as it is now only once', async () => {
      const n = await create({ title: 'Imported', bodyHtml: '<p>as it came</p>' });
      const [row] = await t.db.select().from(notes).where(eq(notes.id, n.id));
      await t.db.insert(noteVersions).values({
        noteId: n.id,
        title: row!.title,
        bodyText: 'as it came',
        createdBy: row!.ownerId,
      });
      const res = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions?current=true`,
        headers: { cookie },
      });
      expect(res.json()).toMatchObject([{ id: n.id, current: true }]);
    });

    it('captures list edits made through the items API', async () => {
      const n = await create({ type: 'list', title: 'Groceries', items: [{ text: 'milk' }] });
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${n.id}/items`,
        headers: { cookie },
        payload: { text: 'bread' },
      });
      expect(res.statusCode).toBe(201);

      const versions = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions`,
        headers: { cookie },
      });
      const metas = versions.json() as { id: string }[];
      expect(metas).toHaveLength(1);

      const download = await t.app.inject({
        method: 'GET',
        url: `/api/notes/${n.id}/versions/${metas[0]!.id}/download`,
        headers: { cookie },
      });
      expect(download.body).toContain('milk');
      expect(download.body).not.toContain('bread');
    });

    describe('markdown storage', () => {
      const versionsOf = async (id: string) => {
        const res = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${id}/versions`,
          headers: { cookie },
        });
        return res.json() as { id: string }[];
      };

      it('keeps formatting through snapshot, download and restore', async () => {
        const n = await create({
          title: 'Formatted',
          bodyHtml:
            '<h2>Plan</h2><p><strong>bold</strong> and <em>it</em></p><ul><li>a</li><li>b</li></ul>',
        });
        await t.db
          .update(notes)
          .set({ updatedAt: new Date(Date.now() - 11 * 60 * 1000) })
          .where(eq(notes.id, n.id));
        const edit = await t.app.inject({
          method: 'PATCH',
          url: `/api/notes/${n.id}`,
          headers: { cookie },
          payload: { title: 'Flattened', bodyHtml: '<p>plain now</p>' },
        });
        expect(edit.statusCode).toBe(200);

        const metas = await versionsOf(n.id);
        expect(metas).toHaveLength(1);

        const download = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${n.id}/versions/${metas[0]!.id}/download`,
          headers: { cookie },
        });
        expect(download.statusCode).toBe(200);
        expect(download.headers['content-type']).toContain('text/markdown');
        expect(download.headers['content-disposition']).toMatch(/^attachment; filename=".+\.md"$/);
        expect(download.body).toContain('# Formatted');
        expect(download.body).toContain('## Plan');
        expect(download.body).toContain('**bold**');
        expect(download.body).toMatch(/^- a$/m);
        expect(download.body).toMatch(/^- b$/m);

        const restore = await t.app.inject({
          method: 'POST',
          url: `/api/notes/${n.id}/versions/${metas[0]!.id}/restore`,
          headers: { cookie },
        });
        expect(restore.statusCode).toBe(200);
        const restored = restore.json() as FullNote;
        expect(restored.title).toBe('Formatted');
        expect(restored.bodyHtml).toContain('<strong>bold</strong>');
        expect(restored.bodyHtml).toContain('<em>it</em>');
        expect(restored.bodyHtml).toContain('<h2>Plan</h2>');
        expect(restored.bodyHtml).toContain('<ul>');
        expect(restored.bodyHtml).toContain('<li>a</li>');
      });

      it('restores a legacy plain-text version row without losing a character', async () => {
        const n = await create({ title: 'Legacy', bodyHtml: '<p>now</p>' });
        const legacy = 'first line\nsecond line #1 costs 5*3 and a_b_c';
        const [row] = await t.db
          .insert(noteVersions)
          .values({ noteId: n.id, title: 'Old title', bodyText: legacy })
          .returning();

        const download = await t.app.inject({
          method: 'GET',
          url: `/api/notes/${n.id}/versions/${row!.id}/download`,
          headers: { cookie },
        });
        expect(download.statusCode).toBe(200);
        expect(download.body).toContain(legacy);

        const restore = await t.app.inject({
          method: 'POST',
          url: `/api/notes/${n.id}/versions/${row!.id}/restore`,
          headers: { cookie },
        });
        expect(restore.statusCode).toBe(200);
        const restored = restore.json() as FullNote;
        expect(restored.title).toBe('Old title');
        for (const piece of ['first line', 'second line', '#1', '5*3', 'a_b_c']) {
          expect(restored.bodyHtml).toContain(piece);
        }
      });
    });
  });
});

describe('notes authz matrix', () => {
  let t: TestApp;
  let ownerCookie: string;
  let collabCookie: string;
  let strangerCookie: string;
  let noteId: string;

  beforeAll(async () => {
    t = await createTestApp();
    ownerCookie = await t.signUp('o@example.com', 'O');
    collabCookie = await t.signUp('c@example.com', 'C');
    strangerCookie = await t.signUp('s@example.com', 'S');

    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: ownerCookie },
      payload: { title: 'Shared note', bodyHtml: '<p>content</p>' },
    });
    noteId = (res.json() as FullNote).id;

    // Sharing API arrives in M7; create the collaborator membership directly.
    const collabSession = await t.app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie: collabCookie },
    });
    const collabId = collabSession.json().user.id as string;
    await t.db.insert(noteMembers).values({
      noteId,
      userId: collabId,
      role: 'collaborator',
      position: 'a0',
    });
  });
  afterAll(async () => {
    await t.close();
  });

  interface Case {
    op: string;
    request: (cookie: string) => {
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      payload?: unknown;
    };
    owner: number;
    collaborator: number;
    stranger: number;
  }

  const CASES: Case[] = [
    {
      op: 'patch content',
      request: () => ({ method: 'PATCH', url: `/api/notes/@id`, payload: { title: 'x' } }),
      owner: 200,
      collaborator: 200,
      stranger: 404,
    },
    {
      op: 'patch state',
      request: () => ({ method: 'PATCH', url: `/api/notes/@id/state`, payload: { color: 'mint' } }),
      owner: 200,
      collaborator: 200,
      stranger: 404,
    },
    {
      op: 'copy',
      request: () => ({ method: 'POST', url: `/api/notes/@id/copy` }),
      owner: 201,
      collaborator: 201,
      stranger: 404,
    },
    {
      op: 'convert',
      request: () => ({ method: 'POST', url: `/api/notes/@id/convert`, payload: { to: 'text' } }),
      owner: 200,
      collaborator: 200,
      stranger: 404,
    },
    {
      op: 'list versions',
      request: () => ({ method: 'GET', url: `/api/notes/@id/versions` }),
      owner: 200,
      collaborator: 200,
      stranger: 404,
    },
    {
      op: 'trash',
      request: () => ({ method: 'POST', url: `/api/notes/@id/trash` }),
      owner: 200,
      collaborator: 403,
      stranger: 404,
    },
    {
      op: 'restore',
      request: () => ({ method: 'POST', url: `/api/notes/@id/restore` }),
      owner: 200,
      collaborator: 403,
      stranger: 404,
    },
    {
      op: 'delete forever',
      request: () => ({ method: 'DELETE', url: `/api/notes/@id` }),
      owner: 409, // not trashed at assertion time — authz passes, precondition fails
      collaborator: 403,
      stranger: 404,
    },
  ];

  for (const c of CASES) {
    it(`${c.op}: owner=${c.owner} collaborator=${c.collaborator} stranger=${c.stranger}`, async () => {
      for (const [who, cookie, expected] of [
        ['stranger', strangerCookie, c.stranger],
        ['collaborator', collabCookie, c.collaborator],
        ['owner', ownerCookie, c.owner],
      ] as const) {
        const req = c.request(cookie);
        const res = await t.app.inject({
          method: req.method,
          url: req.url.replace('@id', noteId),
          headers: { cookie },
          ...(req.payload !== undefined ? { payload: req.payload as Record<string, unknown> } : {}),
        });
        expect(res.statusCode, `${c.op} as ${who}`).toBe(expected);
        // Restore state mutated by owner-level ops so later cases see a live note.
        if (who === 'owner' && c.op === 'trash') {
          await t.app.inject({
            method: 'POST',
            url: `/api/notes/${noteId}/restore`,
            headers: { cookie: ownerCookie },
          });
        }
      }
    });
  }

  it('collaborator state changes are isolated per user', async () => {
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/state`,
      headers: { cookie: collabCookie },
      payload: { color: 'coral', pinned: true, completedCollapsed: true },
    });
    const ownerList = await t.app.inject({
      method: 'GET',
      url: '/api/notes',
      headers: { cookie: ownerCookie },
    });
    const ownerNote = (ownerList.json() as FullNote[]).find((n) => n.id === noteId);
    expect(ownerNote?.color).toBe('mint'); // owner's own color from the matrix run
    expect(ownerNote?.pinned).toBe(false);
    expect(ownerNote?.completedCollapsed).toBe(false);
  });
});
