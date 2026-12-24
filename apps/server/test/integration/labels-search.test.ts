import type { FullNote, Label, LabelsMerged } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { labels } from '../../src/db/schema/labels.js';
import { notes } from '../../src/db/schema/notes.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

describe('labels', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('labels@example.com', 'Labels');
  });
  afterAll(async () => {
    await t.close();
  });

  const createLabel = async (name: string, expectStatus = 201) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name },
    });
    expect(res.statusCode).toBe(expectStatus);
    return res.statusCode === 201 ? (res.json() as Label) : res.json();
  };

  // Manual order, not alphabetical: a new label appends to the bottom, where
  // the user last saw the list end.
  it('creates, lists in manual order, renames and deletes labels', async () => {
    await createLabel('Work');
    await createLabel('alpha');
    const list = await t.app.inject({ method: 'GET', url: '/api/labels', headers: { cookie } });
    expect((list.json() as Label[]).map((l) => l.name)).toEqual(['Work', 'alpha']);

    const work = (list.json() as Label[])[0]!;
    expect(work.color).toBe('default');
    expect(work.emoji).toBeNull();

    const renamed = await t.app.inject({
      method: 'PATCH',
      url: `/api/labels/${work.id}`,
      headers: { cookie },
      payload: { name: 'Beta' },
    });
    expect(renamed.statusCode).toBe(200);

    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/labels/${work.id}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);
  });

  // Creates in flight at the same time used to read the same "last sibling",
  // write the same position and let the name tiebreak reorder them — the e2e
  // saw "Apple, Zebra" after typing Zebra then Apple. The count against the cap
  // had the same race.
  it('labels created concurrently get distinct positions and never pass the cap', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('race@example.com', 'Race');
      const create = (name: string) =>
        fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name },
        });

      const burst = await Promise.all(
        Array.from({ length: 12 }, (_, i) => create(`burst ${String(i).padStart(2, '0')}`)),
      );
      expect(burst.map((r) => r.statusCode)).toEqual(Array(12).fill(201));
      const positions = burst.map((r) => (r.json() as Label).position);
      expect(new Set(positions).size).toBe(positions.length);

      // Fill up to two below the cap, then race five creates for the last two slots.
      const room = LIMITS.labelsPerUserMax - 12 - 2;
      for (let i = 0; i < room; i++) await create(`fill ${String(i).padStart(2, '0')}`);
      const last = await Promise.all(
        Array.from({ length: 5 }, (_, i) => create(`last ${String(i).padStart(2, '0')}`)),
      );
      expect(last.filter((r) => r.statusCode === 201)).toHaveLength(2);
      const list = await fresh.app.inject({
        method: 'GET',
        url: '/api/labels',
        headers: { cookie: c },
      });
      expect(list.json() as Label[]).toHaveLength(LIMITS.labelsPerUserMax);
    } finally {
      await fresh.close();
    }
  });

  it('patches colour, emoji and position independently', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('style@example.com', 'Style');
      const mk = async (name: string) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name },
        });
        return res.json() as Label;
      };
      const first = await mk('first');
      const second = await mk('second');
      const third = await mk('third');

      const styled = await fresh.app.inject({
        method: 'PATCH',
        url: `/api/labels/${second.id}`,
        headers: { cookie: c },
        payload: { color: 'mint', emoji: '⭐' },
      });
      expect(styled.statusCode).toBe(200);
      expect(styled.json()).toMatchObject({ color: 'mint', emoji: '⭐', name: 'second' });

      // Move `third` in front of `first` — one row written, order changes.
      const before = third.position;
      const moved = await fresh.app.inject({
        method: 'PATCH',
        url: `/api/labels/${third.id}`,
        headers: { cookie: c },
        payload: { position: 'Zz' },
      });
      expect(moved.statusCode).toBe(200);
      expect((moved.json() as Label).position).not.toBe(before);

      const list = await fresh.app.inject({
        method: 'GET',
        url: '/api/labels',
        headers: { cookie: c },
      });
      expect((list.json() as Label[]).map((l) => l.name)).toEqual(['third', 'first', 'second']);

      // Clearing the emoji is a null, not an omission.
      const cleared = await fresh.app.inject({
        method: 'PATCH',
        url: `/api/labels/${second.id}`,
        headers: { cookie: c },
        payload: { emoji: null },
      });
      expect((cleared.json() as Label).emoji).toBeNull();
      expect((cleared.json() as Label).color).toBe('mint');

      const empty = await fresh.app.inject({
        method: 'PATCH',
        url: `/api/labels/${first.id}`,
        headers: { cookie: c },
        payload: {},
      });
      expect(empty.statusCode).toBe(400);
    } finally {
      await fresh.close();
    }
  });

  it('refuses an emoji past 16 characters, in the API and in the database', async () => {
    const label = (await createLabel('Emoji limit')) as Label;
    const patch = (emoji: string | null) =>
      t.app.inject({
        method: 'PATCH',
        url: `/api/labels/${label.id}`,
        headers: { cookie },
        payload: { emoji },
      });

    const longest = '⭐'.repeat(16);
    const ok = await patch(longest);
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as Label).emoji).toBe(longest);

    const tooLong = await patch('⭐'.repeat(17));
    expect(tooLong.statusCode).toBe(400);
    // The rejected write left the stored value alone.
    const list = (
      await t.app.inject({ method: 'GET', url: '/api/labels', headers: { cookie } })
    ).json() as Label[];
    expect(list.find((l) => l.id === label.id)?.emoji).toBe(longest);

    // The CHECK constraint is the backstop for anything that skips the API.
    const direct = t.db
      .update(labels)
      .set({ emoji: '⭐'.repeat(17) })
      .where(eq(labels.id, label.id));
    await expect(direct).rejects.toThrow();
  });

  it('rejects duplicates case-insensitively', async () => {
    await createLabel('Ideas');
    const dup = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name: 'ideas' },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('label_exists');
  });

  it('scopes the duplicate check to the sibling group, not the account', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('nest@example.com', 'Nest');
      const mk = async (name: string, parentId: string | null = null, expectStatus = 201) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name, parentId },
        });
        expect(res.statusCode).toBe(expectStatus);
        return res.json() as Label;
      };

      const work = await mk('Work');
      const personal = await mk('Personal');
      // The whole point of folders: the same leaf name under two parents.
      const workIdeas = await mk('Ideas', work.id);
      const personalIdeas = await mk('Ideas', personal.id);
      expect(workIdeas.id).not.toBe(personalIdeas.id);
      // Still one "Ideas" per parent, though.
      await mk('ideas', work.id, 409);
      // And still one per root.
      await mk('work', null, 409);

      // Depth-first: a parent is immediately followed by its subtree.
      const list = await fresh.app.inject({
        method: 'GET',
        url: '/api/labels',
        headers: { cookie: c },
      });
      expect((list.json() as Label[]).map((l) => l.name)).toEqual([
        'Work',
        'Ideas',
        'Personal',
        'Ideas',
      ]);
    } finally {
      await fresh.close();
    }
  });

  it('refuses to nest a label inside itself or its own descendant', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('cycle@example.com', 'Cycle');
      const mk = async (name: string, parentId: string | null = null) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name, parentId },
        });
        return res.json() as Label;
      };
      const root = await mk('Root');
      const child = await mk('Child', root.id);
      const grandchild = await mk('Grandchild', child.id);

      const reparent = (id: string, parentId: string) =>
        fresh.app.inject({
          method: 'PATCH',
          url: `/api/labels/${id}`,
          headers: { cookie: c },
          payload: { parentId },
        });

      // The DB check catches this one.
      expect((await reparent(root.id, root.id)).statusCode).toBe(400);
      // This one needs the ancestry walk: it would strand the whole subtree.
      const underGrandchild = await reparent(root.id, grandchild.id);
      expect(underGrandchild.statusCode).toBe(400);
      expect(underGrandchild.json().code).toBe('label_cycle');

      // A parent that is not mine reads as missing, never as an oracle.
      const other = await fresh.signUp('cycle2@example.com', 'Other');
      const theirs = await fresh.app.inject({
        method: 'POST',
        url: '/api/labels',
        headers: { cookie: other },
        payload: { name: 'Theirs' },
      });
      const stolen = await reparent(child.id, (theirs.json() as Label).id);
      expect(stolen.statusCode).toBe(404);
    } finally {
      await fresh.close();
    }
  });

  it('deleting a parent takes its whole subtree, and the notes survive', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('cascade@example.com', 'Cascade');
      const mk = async (name: string, parentId: string | null = null) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name, parentId },
        });
        return res.json() as Label;
      };
      const root = await mk('Root');
      const child = await mk('Child', root.id);
      const grandchild = await mk('Grandchild', child.id);
      const keep = await mk('Untouched');

      const noteRes = await fresh.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: c },
        payload: { title: 'Filed deep' },
      });
      const noteId = (noteRes.json() as FullNote).id;
      await fresh.app.inject({
        method: 'PUT',
        url: `/api/notes/${noteId}/labels/${grandchild.id}`,
        headers: { cookie: c },
      });

      const del = await fresh.app.inject({
        method: 'DELETE',
        url: `/api/labels/${root.id}`,
        headers: { cookie: c },
      });
      expect(del.statusCode).toBe(204);

      const left = await fresh.app.inject({
        method: 'GET',
        url: '/api/labels',
        headers: { cookie: c },
      });
      expect((left.json() as Label[]).map((l) => l.id)).toEqual([keep.id]);

      // The note itself is untouched; only the assignment went with the label.
      const note = await fresh.app.inject({
        method: 'GET',
        url: `/api/notes/${noteId}`,
        headers: { cookie: c },
      });
      expect(note.statusCode).toBe(200);
      expect((note.json() as FullNote).labelIds).toEqual([]);
    } finally {
      await fresh.close();
    }
  });

  it('merges a label into another, with what is filed under it', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('merge-labels@example.com', 'Merge');
      const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
        fresh.app.inject({ method, url, headers: { cookie: c }, ...(payload && { payload }) });
      const mk = async (name: string, parentId: string | null = null) =>
        (await call('POST', '/api/labels', { name, parentId })).json() as Label;
      const note = async (title: string, ...labelIds: string[]) => {
        const { id } = (await call('POST', '/api/notes', { title })).json() as FullNote;
        for (const labelId of labelIds) await call('PUT', `/api/notes/${id}/labels/${labelId}`);
        return id;
      };
      const labelsOf = async (id: string) =>
        ((await call('GET', `/api/notes/${id}`)).json() as FullNote).labelIds.sort();

      const from = await mk('Jobs');
      const into = await mk('Work');
      const fromIdeas = await mk('ideas', from.id);
      const intoIdeas = await mk('Ideas', into.id);
      const moved = await mk('Clients', from.id);
      const one = await note('Only the first', from.id);
      const both = await note('Both', from.id, into.id);
      const under = await note('Under it', fromIdeas.id, moved.id);

      const res = await call('POST', `/api/labels/${from.id}/merge`, { into: into.id });
      expect(res.statusCode).toBe(200);
      const { merged, labels: left } = res.json() as LabelsMerged;
      expect(merged).toEqual([
        { from: fromIdeas.id, into: intoIdeas.id },
        { from: from.id, into: into.id },
      ]);
      expect(left.map((l) => [l.name, l.parentId])).toEqual([
        ['Work', null],
        ['Ideas', into.id],
        ['Clients', into.id],
      ]);
      expect(await labelsOf(one)).toEqual([into.id]);
      expect(await labelsOf(both)).toEqual([into.id]);
      expect(await labelsOf(under)).toEqual([intoIdeas.id, moved.id].sort());

      // Area/Plans/Old/Plans/Old/Deepest: what goes is the first Old, not the one below it.
      const area = await mk('Area');
      const plans = await mk('Plans', area.id);
      const going = await mk('Old', plans.id);
      const plansBelow = await mk('Plans', going.id);
      const oldBelow = await mk('Old', plansBelow.id);
      const deepest = await mk('Deepest', oldBelow.id);
      const deep = await note('Deep down', deepest.id);
      const all = await call('POST', `/api/labels/${going.id}/merge`, { into: area.id });
      expect((all.json() as LabelsMerged).labels.map((l) => [l.name, l.parentId])).toEqual(
        expect.arrayContaining([
          ['Plans', area.id],
          ['Old', plans.id],
          ['Deepest', oldBelow.id],
        ]),
      );
      expect(await labelsOf(deep)).toEqual([deepest.id]);

      // A sub-label may be called what the label it moves up from was.
      const twice = await mk('Clients', moved.id);
      const up = await call('POST', `/api/labels/${moved.id}/merge`, { into: into.id });
      expect((up.json() as LabelsMerged).labels.map((l) => l.id)).toContain(twice.id);

      expect(
        (await call('POST', `/api/labels/${into.id}/merge`, { into: intoIdeas.id })).json().code,
      ).toBe('label_cycle');
      expect(
        (await call('POST', `/api/labels/${into.id}/merge`, { into: into.id })).statusCode,
      ).toBe(400);
      const other = await fresh.signUp('merge-other@example.com', 'Other');
      const theirs = await fresh.app.inject({
        method: 'POST',
        url: `/api/labels/${into.id}/merge`,
        headers: { cookie: other },
        payload: { into: intoIdeas.id },
      });
      expect(theirs.statusCode).toBe(404);
    } finally {
      await fresh.close();
    }
  });

  it('rejects a "/" in a name, because that is what a path is made of', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name: 'Work/Ideas' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('enforces the cap on labels', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('cap@example.com', 'Cap');
      for (let i = 0; i < LIMITS.labelsPerUserMax; i++) {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name: `label-${i}` },
        });
        expect(res.statusCode).toBe(201);
      }
      const over = await fresh.app.inject({
        method: 'POST',
        url: '/api/labels',
        headers: { cookie: c },
        payload: { name: 'one-too-many' },
      });
      expect(over.statusCode).toBe(400);
      expect(over.json().code).toBe('label_limit_reached');
    } finally {
      await fresh.close();
    }
  });

  it('assigns and removes labels on notes (idempotent), reflected in FullNote', async () => {
    const label = (await createLabel('Chips')) as Label;
    const noteRes = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'Labeled' },
    });
    const note = noteRes.json() as FullNote;

    for (let i = 0; i < 2; i++) {
      const put = await t.app.inject({
        method: 'PUT',
        url: `/api/notes/${note.id}/labels/${label.id}`,
        headers: { cookie },
      });
      expect(put.statusCode).toBe(204);
    }

    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const fetched = (list.json() as FullNote[]).find((n) => n.id === note.id);
    expect(fetched?.labelIds).toEqual([label.id]);

    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/labels/${label.id}`,
      headers: { cookie },
    });
    expect(del.statusCode).toBe(204);
  });

  it("cannot use someone else's label on my note", async () => {
    const other = await t.signUp('other-labels@example.com', 'Other');
    const otherLabel = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie: other },
      payload: { name: 'NotYours' },
    });
    const noteRes = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'Mine' },
    });
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${(noteRes.json() as FullNote).id}/labels/${(otherLabel.json() as Label).id}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(404);
  });

  it('copying a note clones my labels', async () => {
    const label = (await createLabel('CopyMe')) as Label;
    const noteRes = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie },
      payload: { title: 'Copy labels' },
    });
    const note = noteRes.json() as FullNote;
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${note.id}/labels/${label.id}`,
      headers: { cookie },
    });

    const copy = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/copy`,
      headers: { cookie },
    });
    expect((copy.json() as FullNote).labelIds).toEqual([label.id]);
  });
});

describe('search (FTS)', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('search@example.com', 'Search');

    const make = (payload: Record<string, unknown>) =>
      t.app.inject({ method: 'POST', url: '/api/notes', headers: { cookie }, payload });

    await make({ title: 'Ação de graças', bodyHtml: '<p>Receita de peru</p>' });
    await make({ title: 'Groceries', bodyHtml: '<p>See https://example.com/list</p>' });
    await make({
      title: 'Compras',
      type: 'list',
      items: [{ text: 'Café torrado' }, { text: 'Pão francês' }],
    });
    const archived = await make({ title: 'Archived treasure', bodyHtml: '<p>gold coin</p>' });
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${(archived.json() as FullNote).id}/state`,
      headers: { cookie },
      payload: { archived: true },
    });
    const trashed = await make({ title: 'Trashed secret', bodyHtml: '<p>gold bar</p>' });
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${(trashed.json() as FullNote).id}/trash`,
      headers: { cookie },
    });
  });
  afterAll(async () => {
    await t.close();
  });

  const search = async (qs: string) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/search?${qs}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as FullNote[]).map((n) => n.title);
  };

  it('matches accent-insensitively in both directions (PT/EN)', async () => {
    expect(await search('q=acao')).toContain('Ação de graças');
    expect(await search('q=ação')).toContain('Ação de graças');
    expect(await search('q=cafe')).toContain('Compras'); // item text match
  });

  it('matches word prefixes', async () => {
    expect(await search('q=groc')).toContain('Groceries');
    expect(await search('q=receit')).toContain('Ação de graças');
  });

  it('includes archived, excludes trashed', async () => {
    const titles = await search('q=gold');
    expect(titles).toContain('Archived treasure');
    expect(titles).not.toContain('Trashed secret');
  });

  it('filters by type', async () => {
    expect(await search('type=list')).toEqual(['Compras']);
    expect(await search('type=url')).toEqual(['Groceries']);
    expect(await search('type=image')).toEqual([]);
  });

  it('finds an address typed without https://, in a text and in a list', async () => {
    const make = async (payload: object) => {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload,
      });
      expect(res.statusCode).toBe(201);
      const { id, title, hasLinks } = res.json() as FullNote;
      return { id, title, hasLinks };
    };
    const made = [
      await make({ type: 'text', title: 'Bare host', bodyHtml: '<p>see example.com/a</p>' }),
      await make({ type: 'list', title: 'Bare item', items: [{ text: 'www.example.org' }] }),
      await make({ type: 'text', title: 'Only mail', bodyHtml: '<p>john@example.com</p>' }),
      await make({ type: 'text', title: 'A file', bodyHtml: '<p>notes.txt and 1.2.3.4</p>' }),
    ];
    expect(made.map((n) => [n.title, n.hasLinks])).toEqual([
      ['Bare host', true],
      ['Bare item', true],
      ['Only mail', false],
      ['A file', false],
    ]);
    // The query and the note's own flag give the same answer.
    const found = await search('type=url');
    for (const note of made) expect(found.includes(note.title)).toBe(note.hasLinks);
    for (const { id } of made) {
      await t.app.inject({ method: 'POST', url: `/api/notes/${id}/trash`, headers: { cookie } });
    }
  });

  it('filters by color and label', async () => {
    const labelRes = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name: 'Receitas' },
    });
    const label = labelRes.json() as Label;
    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const acao = (list.json() as FullNote[]).find((n) => n.title.startsWith('Ação'))!;
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${acao.id}/labels/${label.id}`,
      headers: { cookie },
    });
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${acao.id}/state`,
      headers: { cookie },
      payload: { color: 'coral' },
    });

    expect(await search('label=receitas')).toEqual(['Ação de graças']);
    expect(await search('color=coral')).toEqual(['Ação de graças']);
    expect(await search('q=peru&color=coral')).toEqual(['Ação de graças']);
    expect(await search('q=groceries&color=coral')).toEqual([]);
  });

  it('filters by collaborator (the "People" filter)', async () => {
    const otherCookie = await t.signUp('search-collab@example.com', 'Collab');
    const others = await t.app.inject({
      method: 'GET',
      url: '/api/notes',
      headers: { cookie: otherCookie },
    });
    expect(others.json()).toEqual([]);

    const list = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    const groceries = (list.json() as FullNote[]).find((n) => n.title === 'Groceries')!;
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${groceries.id}/collaborators`,
      headers: { cookie },
      payload: { email: 'search-collab@example.com' },
    });
    expect(invite.statusCode).toBe(201);
    const collabId = (invite.json() as { userId: string }).userId;

    expect(await search(`collaborator=${collabId}`)).toEqual(['Groceries']);
    expect(await search(`q=groceries&collaborator=${collabId}`)).toEqual(['Groceries']);
    expect(await search(`q=peru&collaborator=${collabId}`)).toEqual([]);
    // Someone who shares nothing with me matches nothing, never everything.
    expect(await search('collaborator=nobody')).toEqual([]);
  });

  it('reads operators out of q, the same language the client parses', async () => {
    const labelRes = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie },
      payload: { name: 'Ops' },
    });
    const label = labelRes.json() as Label;
    const make = async (payload: Record<string, unknown>) => {
      const res = await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie },
        payload,
      });
      return (res.json() as FullNote).id;
    };
    const one = await make({ title: 'Alpha one', bodyHtml: '<p>alpha beta</p>' });
    await make({ title: 'Alpha two', bodyHtml: '<p>alpha gamma</p>' });
    await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${one}/labels/${label.id}`,
      headers: { cookie },
    });
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${one}/state`,
      headers: { cookie },
      payload: { color: 'sand', pinned: true },
    });

    const find = async (q: string) => (await search(`q=${encodeURIComponent(q)}`)).sort();

    expect(await find('alpha')).toEqual(['Alpha one', 'Alpha two']);
    expect(await find('alpha label:ops')).toEqual(['Alpha one']);
    expect(await find('alpha -label:ops')).toEqual(['Alpha two']);
    // `sand` is the palette name, `yellow` the everyday word for it.
    expect(await find('alpha color:yellow')).toEqual(['Alpha one']);
    expect(await find('alpha is:pinned')).toEqual(['Alpha one']);
    expect(await find('alpha -is:pinned')).toEqual(['Alpha two']);
    expect(await find('alpha -gamma')).toEqual(['Alpha one']);
    expect(await find('is:archived')).toEqual(['Archived treasure']);
    expect(await find('has:list')).toEqual(['Compras']);
    // Dates are the edited day in UTC; the far future has nothing after it.
    expect(await find('alpha after:2999-01-01')).toEqual([]);
    expect(await find('alpha before:2999-01-01')).toEqual(['Alpha one', 'Alpha two']);
    // An operator we don't understand stays a word, and finds nothing here.
    expect(await find('alpha has:pdf')).toEqual([]);
  });

  it('neutralizes tsquery operator injection', async () => {
    // Operators are stripped; remaining terms AND-join: gold + coin both
    // appear in "Archived treasure" (and nothing 500s).
    expect(await search(`q=${encodeURIComponent("gold & !coin | ')")}`)).toContain(
      'Archived treasure',
    );
    expect(await search(`q=${encodeURIComponent('(((*&|!')}`)).toBeInstanceOf(Array);
  });

  it('returns a ts_headline snippet for text queries, null without one', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/search?q=peru',
      headers: { cookie },
    });
    const hit = (res.json() as (FullNote & { headline: string | null })[]).find((n) =>
      n.title.startsWith('Ação'),
    );
    expect(hit?.headline).toContain('<b>');
    expect(hit?.headline?.toLowerCase()).toContain('peru');

    const untyped = await t.app.inject({
      method: 'GET',
      url: '/api/search?type=list',
      headers: { cookie },
    });
    for (const n of untyped.json() as { headline: string | null }[]) {
      expect(n.headline).toBeNull();
    }
  });

  it('GET /notes filters by label name, case-insensitively, combined with view', async () => {
    const listByLabel = async (qs: string) => {
      const res = await t.app.inject({
        method: 'GET',
        url: `/api/notes?${qs}`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      return (res.json() as FullNote[]).map((n) => n.title);
    };

    // "Receitas" was attached to "Ação de graças" in the label/color test above.
    expect(await listByLabel('label=RECEITAS')).toEqual(['Ação de graças']);
    expect(await listByLabel('view=active&label=receitas')).toEqual(['Ação de graças']);
    expect(await listByLabel('view=archived&label=receitas')).toEqual([]);
    expect(await listByLabel('label=nonexistent')).toEqual([]);
  });

  it('a label path matches its sub-labels, in GET /notes and in search alike', async () => {
    const fresh = await createTestApp();
    try {
      const c = await fresh.signUp('subtree@example.com', 'Subtree');
      const mk = async (name: string, parentId: string | null = null) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/labels',
          headers: { cookie: c },
          payload: { name, parentId },
        });
        return res.json() as Label;
      };
      const work = await mk('Work');
      const clients = await mk('Clients', work.id);
      const personal = await mk('Personal');
      const personalIdeas = await mk('Ideas', personal.id);

      const note = async (title: string, labelId: string) => {
        const res = await fresh.app.inject({
          method: 'POST',
          url: '/api/notes',
          headers: { cookie: c },
          payload: { title },
        });
        const id = (res.json() as FullNote).id;
        await fresh.app.inject({
          method: 'PUT',
          url: `/api/notes/${id}/labels/${labelId}`,
          headers: { cookie: c },
        });
      };
      await note('Deep', clients.id);
      await note('Shallow', work.id);
      await note('Elsewhere', personalIdeas.id);

      const titles = async (url: string) => {
        const res = await fresh.app.inject({ method: 'GET', url, headers: { cookie: c } });
        expect(res.statusCode).toBe(200);
        return (res.json() as FullNote[]).map((n) => n.title).sort();
      };

      // The folder answers for what is filed under it…
      expect(await titles('/api/notes?label=Work')).toEqual(['Deep', 'Shallow']);
      // …and the child answers only for itself.
      expect(await titles('/api/notes?label=Work/Clients')).toEqual(['Deep']);
      expect(await titles(`/api/search?label=${encodeURIComponent('Work')}`)).toEqual([
        'Deep',
        'Shallow',
      ]);
      expect(await titles(`/api/search?q=${encodeURIComponent('label:"Work/Clients"')}`)).toEqual([
        'Deep',
      ]);
      // A bare leaf name resolves only while it is unambiguous.
      expect(await titles('/api/notes?label=Clients')).toEqual(['Deep']);
      // Two labels named "Ideas" would answer to none — here there is one.
      expect(await titles('/api/notes?label=Ideas')).toEqual(['Elsewhere']);
      await mk('Ideas', work.id);
      expect(await titles('/api/notes?label=Ideas')).toEqual([]);
      // Negation follows the same subtree rule.
      expect(await titles(`/api/search?q=${encodeURIComponent('-label:Work')}`)).toEqual([
        'Elsewhere',
      ]);
    } finally {
      await fresh.close();
    }
  });
});

describe('search operators on the server', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('operators@example.com', 'Operators');
  });
  afterAll(async () => {
    await t.close();
  });

  const post = async (url: string, payload: Record<string, unknown>) => {
    const res = await t.app.inject({ method: 'POST', url, headers: { cookie }, payload });
    expect(res.statusCode).toBe(201);
    return res.json();
  };
  const makeNote = async (payload: Record<string, unknown>) =>
    (await post('/api/notes', payload)) as FullNote;
  const makeLabel = async (name: string) => (await post('/api/labels', { name })) as Label;
  const attach = async (noteId: string, labelId: string) => {
    const res = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/labels/${labelId}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(204);
  };
  const colorize = async (noteId: string, color: string) => {
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/state`,
      headers: { cookie },
      payload: { color },
    });
    expect(res.statusCode).toBe(200);
  };
  const find = async (q: string) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/search?q=${encodeURIComponent(q)}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as FullNote[]).map((n) => n.title).sort();
  };

  it('ANDs repeated label: terms and ORs repeated color: terms', async () => {
    const a = await makeLabel('opsa');
    const b = await makeLabel('opsb');
    const both = await makeNote({ title: 'Has both' });
    const onlyA = await makeNote({ title: 'Has only a' });
    const onlyB = await makeNote({ title: 'Has only b' });
    await attach(both.id, a.id);
    await attach(both.id, b.id);
    await attach(onlyA.id, a.id);
    await attach(onlyB.id, b.id);

    expect(await find('label:opsa label:opsb')).toEqual(['Has both']);
    expect(await find('label:opsa')).toEqual(['Has both', 'Has only a']);
    expect(await find('label:opsa -label:opsb')).toEqual(['Has only a']);

    await colorize(both.id, 'coral');
    await colorize(onlyA.id, 'sand');
    await colorize(onlyB.id, 'mint');
    // A note has one color, so two colors can only mean "either".
    expect(await find('color:coral color:sand')).toEqual(['Has both', 'Has only a']);
    expect(await find('color:coral')).toEqual(['Has both']);
    expect(await find('color:coral color:sand -color:sand')).toEqual(['Has both']);
  });

  it('compares after:/before: with the edited day in UTC, at the midnight boundary', async () => {
    const late = await makeNote({ title: 'Edited late', bodyHtml: '<p>datemark</p>' });
    const early = await makeNote({ title: 'Edited early', bodyHtml: '<p>datemark</p>' });
    await t.db
      .update(notes)
      .set({ updatedAt: new Date('2025-03-10T23:30:00Z') })
      .where(eq(notes.id, late.id));
    await t.db
      .update(notes)
      .set({ updatedAt: new Date('2025-03-11T00:30:00Z') })
      .where(eq(notes.id, early.id));

    // after: is inclusive of its own day, before: is exclusive.
    expect(await find('datemark after:2025-03-11')).toEqual(['Edited early']);
    expect(await find('datemark before:2025-03-11')).toEqual(['Edited late']);
    expect(await find('datemark after:2025-03-10')).toEqual(['Edited early', 'Edited late']);
    expect(await find('datemark before:2025-03-12')).toEqual(['Edited early', 'Edited late']);
    expect(await find('datemark after:2025-03-10 before:2025-03-11')).toEqual(['Edited late']);
    expect(await find('datemark after:2025-03-12')).toEqual([]);
    expect(await find('datemark before:2025-03-10')).toEqual([]);
  });

  it('excludes several words at once, and words found only in a checklist item', async () => {
    await makeNote({ title: 'Pie', bodyHtml: '<p>dessert apple</p>' });
    await makeNote({ title: 'Split', bodyHtml: '<p>dessert banana</p>' });
    await makeNote({ title: 'Tart', bodyHtml: '<p>dessert cherry</p>' });
    await makeNote({
      title: 'Shopping',
      type: 'list',
      items: [{ text: 'dessert' }, { text: 'durian' }],
    });

    expect(await find('dessert')).toEqual(['Pie', 'Shopping', 'Split', 'Tart']);
    expect(await find('dessert -apple')).toEqual(['Shopping', 'Split', 'Tart']);
    expect(await find('dessert -apple -banana')).toEqual(['Shopping', 'Tart']);
    expect(await find('dessert -apple -banana -cherry')).toEqual(['Shopping']);
    // `durian` appears only as an item of Shopping, never in a body or title.
    expect(await find('dessert -durian')).toEqual(['Pie', 'Split', 'Tart']);
    expect(await find('dessert -apple -durian')).toEqual(['Split', 'Tart']);
  });

  it('answers a label that does not exist with nothing, and its negation with everything', async () => {
    await makeNote({ title: 'Typo target', bodyHtml: '<p>typomark</p>' });
    const everything = await find('typomark');
    expect(everything).toEqual(['Typo target']);

    expect(await find('label:typo')).toEqual([]);
    expect(await find('typomark label:typo')).toEqual([]);
    expect(await find('typomark -label:typo')).toEqual(['Typo target']);
    // Without any text the negation still returns every note on the board.
    const all = await find('-label:typo');
    expect(all).toContain('Typo target');
    expect(all.length).toBeGreaterThan(1);
  });
});
