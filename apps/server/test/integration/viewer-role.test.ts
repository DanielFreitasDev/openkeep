import type { Attachment, DrawingData, FullNote } from '@openkeep/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MediaEngines } from '../../src/modules/media-text/engines.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/** A one-file multipart body, the way every upload route (and the browser) sends it. */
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

/** The `drawing` JSON field goes before the file so busboy buffers it first. */
function drawingMultipart(fileBuf: Buffer, body: DrawingData) {
  const boundary = `----okboundary${Math.random().toString(36).slice(2)}`;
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

const DRAWING: DrawingData = {
  version: 1,
  width: 800,
  height: 600,
  background: 'none',
  strokes: [{ tool: 'pen', color: '#000000', size: 4, points: [10, 10, 50, 50, 90, 30] }],
};

/** Stand-in OCR and transcriber, so the image-text and transcript routes exist. */
const ENGINES: MediaEngines = {
  ocr: { languages: ['eng'], recognize: async () => 'words' },
  transcriber: { transcribe: async () => 'hello' },
};

/**
 * View-only sharing. The whole feature is the third level in
 * `assertNoteAccess`, so the test that matters is the matrix: which routes a
 * viewer bounces off (shared content) and which ones stay open (their own
 * per-user state, which the model gives every member).
 */
describe('view-only collaborators', () => {
  let t: TestApp;
  let ownerCookie: string;
  let viewerCookie: string;
  let viewerId: string;
  let ownerId: string;
  const viewerEmail = 'viewer@example.com';
  let noteId: string;
  let itemId: string;

  const idOf = async (cookie: string) => {
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie },
    });
    return res.json().user.id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    ownerCookie = await t.signUp('viewer-owner@example.com', 'Owner');
    viewerCookie = await t.signUp(viewerEmail, 'Viewer');
    ownerId = await idOf(ownerCookie);
    viewerId = await idOf(viewerCookie);

    const created = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: ownerCookie },
      payload: { type: 'list', title: 'Groceries', items: [{ text: 'Milk' }] },
    });
    const note = created.json() as FullNote;
    noteId = note.id;
    itemId = note.items[0]!.id;
  });
  afterAll(async () => {
    await t.close();
  });

  it('invites at view-only and the note arrives with role=viewer', async () => {
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      headers: { cookie: ownerCookie },
      payload: { email: viewerEmail, role: 'viewer' },
    });
    expect(invite.statusCode).toBe(201);
    expect(invite.json().role).toBe('viewer');

    const got = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}`,
      headers: { cookie: viewerCookie },
    });
    expect(got.statusCode).toBe(200);
    const note = got.json() as FullNote;
    expect(note.role).toBe('viewer');
    expect(note.title).toBe('Groceries');
  });

  it('blocks every write to the shared content with 403 note_read_only', async () => {
    const attempts: [string, string, Record<string, unknown> | undefined][] = [
      ['PATCH', `/api/notes/${noteId}`, { title: 'Hijacked' }],
      ['POST', `/api/notes/${noteId}/items`, { text: 'Sneaked in' }],
      ['PATCH', `/api/notes/${noteId}/items/${itemId}`, { checked: true }],
      ['DELETE', `/api/notes/${noteId}/items/${itemId}`, undefined],
      ['POST', `/api/notes/${noteId}/uncheck-all`, undefined],
      ['POST', `/api/notes/${noteId}/delete-checked`, undefined],
      ['POST', `/api/notes/${noteId}/convert`, { to: 'text' }],
    ];
    for (const [method, url, payload] of attempts) {
      const res = await t.app.inject({
        method: method as 'PATCH',
        url,
        headers: { cookie: viewerCookie },
        ...(payload ? { payload } : {}),
      });
      expect({ url, status: res.statusCode }).toEqual({ url, status: 403 });
      expect(res.json().code).toBe('note_read_only');
    }

    // The note is untouched for everyone else.
    const owned = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}`,
      headers: { cookie: ownerCookie },
    });
    const note = owned.json() as FullNote;
    expect(note.title).toBe('Groceries');
    expect(note.items).toHaveLength(1);
    expect(note.items[0]!.checked).toBe(false);
  });

  it('blocks the note-level owner actions with plain 403', async () => {
    for (const url of [`/api/notes/${noteId}/trash`, `/api/notes/${noteId}/restore`]) {
      const res = await t.app.inject({ method: 'POST', url, headers: { cookie: viewerCookie } });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('forbidden');
    }
  });

  it('keeps the per-user half open: pin, colour, labels, reminder, copy', async () => {
    const state = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/state`,
      headers: { cookie: viewerCookie },
      payload: { pinned: true, color: 'coral' },
    });
    expect(state.statusCode).toBe(200);

    const label = await t.app.inject({
      method: 'POST',
      url: '/api/labels',
      headers: { cookie: viewerCookie },
      payload: { name: 'to read' },
    });
    const attach = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/labels/${label.json().id}`,
      headers: { cookie: viewerCookie },
    });
    expect(attach.statusCode).toBe(204);

    const reminder = await t.app.inject({
      method: 'PUT',
      url: `/api/notes/${noteId}/reminder`,
      headers: { cookie: viewerCookie },
      payload: {
        remindAt: new Date(Date.now() + 3600_000).toISOString(),
        timezone: 'America/Fortaleza',
      },
    });
    expect(reminder.statusCode).toBe(200);

    // Copying reads the source and writes a brand-new note that is mine.
    const copy = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/copy`,
      headers: { cookie: viewerCookie },
    });
    expect(copy.statusCode).toBe(201);
    expect((copy.json() as FullNote).role).toBe('owner');

    // None of it leaked onto the owner's copy of the same note.
    const owned = (
      await t.app.inject({
        method: 'GET',
        url: `/api/notes/${noteId}`,
        headers: { cookie: ownerCookie },
      })
    ).json() as FullNote;
    expect(owned.pinned).toBe(false);
    expect(owned.color).toBe('default');
    expect(owned.reminder).toBeNull();
  });

  it('reads the version history but cannot restore it', async () => {
    // Give the note a version by editing it as the owner twice.
    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}`,
      headers: { cookie: ownerCookie },
      payload: { title: 'Groceries v2' },
    });

    const list = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}/versions`,
      headers: { cookie: viewerCookie },
    });
    expect(list.statusCode).toBe(200);
    const versions = list.json() as { id: string }[];
    // A version must exist, or the restore below would assert nothing.
    expect(versions.length).toBeGreaterThan(0);
    const restore = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/versions/${versions[0]!.id}/restore`,
      headers: { cookie: viewerCookie },
    });
    expect(restore.statusCode).toBe(403);
    expect(restore.json().code).toBe('note_read_only');
  });

  it('only the owner changes permissions, and never their own', async () => {
    const byViewer = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${viewerId}`,
      headers: { cookie: viewerCookie },
      payload: { role: 'collaborator' },
    });
    expect(byViewer.statusCode).toBe(403);

    const ownSelf = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${ownerId}`,
      headers: { cookie: ownerCookie },
      payload: { role: 'viewer' },
    });
    expect(ownSelf.statusCode).toBe(400);

    const stranger = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${crypto.randomUUID()}`,
      headers: { cookie: ownerCookie },
      payload: { role: 'viewer' },
    });
    expect(stranger.statusCode).toBe(404);
  });

  it('promoting to editor opens the content up, demoting closes it again', async () => {
    const promote = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${viewerId}`,
      headers: { cookie: ownerCookie },
      payload: { role: 'collaborator' },
    });
    expect(promote.statusCode).toBe(200);
    expect(promote.json().role).toBe('collaborator');

    const edit = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}`,
      headers: { cookie: viewerCookie },
      payload: { title: 'Now editable' },
    });
    expect(edit.statusCode).toBe(200);

    await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${viewerId}`,
      headers: { cookie: ownerCookie },
      payload: { role: 'viewer' },
    });
    const again = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}`,
      headers: { cookie: viewerCookie },
      payload: { title: 'Nope' },
    });
    expect(again.statusCode).toBe(403);
  });

  it('only the owner takes a viewer off: invited again, they could edit', async () => {
    const editor = await t.signUp('viewer-editor@example.com', 'Editor');
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      headers: { cookie: ownerCookie },
      payload: { email: 'viewer-editor@example.com' },
    });
    const byEditor = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${noteId}/collaborators/${viewerId}`,
      headers: { cookie: editor },
    });
    expect(byEditor.statusCode).toBe(403);
    const seen = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}`,
      headers: { cookie: viewerCookie },
    });
    expect((seen.json() as FullNote).role).toBe('viewer');
  });

  it('a viewer can still leave the note', async () => {
    const leave = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${noteId}/collaborators/${viewerId}`,
      headers: { cookie: viewerCookie },
    });
    expect(leave.statusCode).toBe(204);

    const gone = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}`,
      headers: { cookie: viewerCookie },
    });
    expect(gone.statusCode).toBe(404);
  });
});

/**
 * The same chokepoint, from the attachment side. Every attachment write is a
 * write to the shared content, so a viewer bounces off all of them with the
 * 403 that says why; and the actions that decide whether the note exists or
 * who is on it belong to the owner alone, editors included.
 */
describe('read-only and editor limits beyond the note body', () => {
  let t: TestApp;
  let owner: string;
  let editor: string;
  let viewer: string;
  let editorId: string;
  let viewerId: string;
  let thirdEmail: string;
  let noteId: string;
  let imageId: string;
  let drawingId: string;
  let audioId: string;
  let png: Buffer;

  const PDF_BYTES = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(64, 0x20)]);
  // Header, DocType webm, then the track's codec id: all the sniffer reads.
  const WEBM = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    Buffer.from('\x42\x86\x81\x01webm'),
    Buffer.from('A_OPUS'),
    Buffer.alloc(64),
  ]);

  const idOf = async (cookie: string) =>
    (
      await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })
    ).json().user.id as string;

  const createNote = async (payload: Record<string, unknown> = {}) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: owner },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as FullNote;
  };

  const share = async (id: string, email: string, role: 'collaborator' | 'viewer') => {
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${id}/collaborators`,
      headers: { cookie: owner },
      payload: { email, role },
    });
    expect(res.statusCode).toBe(201);
  };

  const upload = async (url: string, cookie: string, body: { payload: Buffer; headers: object }) =>
    t.app.inject({
      method: 'POST',
      url,
      headers: { ...body.headers, cookie },
      payload: body.payload,
    });

  beforeAll(async () => {
    t = await createTestApp({}, () => ({
      mediaText: { engines: ENGINES, enqueue: async () => {} },
    }));
    owner = await t.signUp('limits-owner@example.com', 'Owner');
    editor = await t.signUp('limits-editor@example.com', 'Editor');
    viewer = await t.signUp('limits-viewer@example.com', 'Viewer');
    thirdEmail = 'limits-third@example.com';
    await t.signUp(thirdEmail, 'Third');
    editorId = await idOf(editor);
    viewerId = await idOf(viewer);
    png = await sharp({
      create: { width: 32, height: 24, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();

    // The owner fills the note, so there is something for a viewer to delete.
    const note = await createNote({ title: 'Shared files' });
    noteId = note.id;
    const image = await upload(
      `/api/notes/${noteId}/attachments`,
      owner,
      multipartBody(png, 'x.png', 'image/png'),
    );
    expect(image.statusCode).toBe(201);
    imageId = (image.json() as Attachment).id;
    const drawn = await upload(
      `/api/notes/${noteId}/drawings`,
      owner,
      drawingMultipart(png, DRAWING),
    );
    expect(drawn.statusCode).toBe(201);
    drawingId = (drawn.json() as Attachment).id;
    const audio = await upload(
      `/api/notes/${noteId}/audio`,
      owner,
      multipartBody(WEBM, 'r.webm', 'audio/webm'),
    );
    expect(audio.statusCode).toBe(201);
    audioId = (audio.json() as Attachment).id;

    await share(noteId, 'limits-viewer@example.com', 'viewer');
    await share(noteId, 'limits-editor@example.com', 'collaborator');
  });
  afterAll(async () => {
    await t.close();
  });

  it('a viewer cannot add, change or remove any attachment', async () => {
    const attempts: [
      string,
      () => Promise<{ statusCode: number; json: () => { code: string } }>,
    ][] = [
      [
        'image upload',
        () =>
          upload(
            `/api/notes/${noteId}/attachments`,
            viewer,
            multipartBody(png, 'y.png', 'image/png'),
          ),
      ],
      [
        'audio upload',
        () =>
          upload(`/api/notes/${noteId}/audio`, viewer, multipartBody(WEBM, 'r.webm', 'audio/webm')),
      ],
      [
        'file upload',
        () =>
          upload(
            `/api/notes/${noteId}/files`,
            viewer,
            multipartBody(PDF_BYTES, 'a.pdf', 'application/pdf'),
          ),
      ],
      [
        'drawing upload',
        () => upload(`/api/notes/${noteId}/drawings`, viewer, drawingMultipart(png, DRAWING)),
      ],
      [
        'drawing replace',
        async () => {
          const body = drawingMultipart(png, DRAWING);
          return t.app.inject({
            method: 'PUT',
            url: `/api/attachments/${drawingId}/drawing`,
            headers: { ...body.headers, cookie: viewer },
            payload: body.payload,
          });
        },
      ],
      [
        'attachment delete',
        () =>
          t.app.inject({
            method: 'DELETE',
            url: `/api/attachments/${imageId}`,
            headers: { cookie: viewer },
          }),
      ],
      [
        'image text',
        () =>
          t.app.inject({
            method: 'POST',
            url: `/api/notes/${noteId}/image-text`,
            headers: { cookie: viewer },
          }),
      ],
      [
        'transcript retry',
        () =>
          t.app.inject({
            method: 'POST',
            url: `/api/attachments/${audioId}/transcript`,
            headers: { cookie: viewer },
          }),
      ],
      [
        'transcript removal',
        () =>
          t.app.inject({
            method: 'DELETE',
            url: `/api/attachments/${audioId}/transcript`,
            headers: { cookie: viewer },
          }),
      ],
    ];
    for (const [what, attempt] of attempts) {
      const res = await attempt();
      expect({ what, status: res.statusCode, code: res.json().code }).toEqual({
        what,
        status: 403,
        code: 'note_read_only',
      });
    }

    // Nothing moved: the owner still sees exactly the three originals.
    const after = (
      await t.app.inject({
        method: 'GET',
        url: `/api/notes/${noteId}`,
        headers: { cookie: owner },
      })
    ).json() as FullNote;
    expect(after.attachments.map((a) => a.id).sort()).toEqual([imageId, drawingId, audioId].sort());
  });

  it('a viewer still reads the attachment bytes', async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/attachments/${imageId}/file`,
      headers: { cookie: viewer },
    });
    expect(res.statusCode).toBe(200);
  });

  /** Everyone on the note but its owner, as [id, role]. */
  const others = async () => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/notes/${noteId}/collaborators`,
      headers: { cookie: owner },
    });
    return (res.json() as { userId: string; role: string }[])
      .filter((m) => m.role !== 'owner')
      .map((m) => [m.userId, m.role])
      .sort();
  };

  it('a viewer cannot invite, re-role or remove anyone', async () => {
    const attempts = [
      t.app.inject({
        method: 'POST',
        url: `/api/notes/${noteId}/collaborators`,
        headers: { cookie: viewer },
        payload: { email: thirdEmail, role: 'collaborator' },
      }),
      t.app.inject({
        method: 'PATCH',
        url: `/api/notes/${noteId}/collaborators/${editorId}`,
        headers: { cookie: viewer },
        payload: { role: 'viewer' },
      }),
      t.app.inject({
        method: 'DELETE',
        url: `/api/notes/${noteId}/collaborators/${editorId}`,
        headers: { cookie: viewer },
      }),
    ];
    for (const res of await Promise.all(attempts)) expect(res.statusCode).toBe(403);
    expect(await others()).toEqual(
      [
        [editorId, 'collaborator'],
        [viewerId, 'viewer'],
      ].sort(),
    );
  });

  // As on Keep: "they can modify and share the note without your permission".
  it('an editor shares the note on and takes people off it, but not its owner', async () => {
    const as = (cookie: string) => ({ headers: { cookie } });
    const invite = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      ...as(editor),
      payload: { email: thirdEmail },
    });
    expect(invite.statusCode).toBe(201);
    const third = invite.json().userId as string;
    expect(await others()).toContainEqual([third, 'collaborator']);

    // What each person may do stays the owner's to say.
    const change = await t.app.inject({
      method: 'PATCH',
      url: `/api/notes/${noteId}/collaborators/${third}`,
      ...as(editor),
      payload: { role: 'viewer' },
    });
    expect(change.statusCode).toBe(403);

    const mine = await t.app.inject({ method: 'GET', url: `/api/notes/${noteId}`, ...as(owner) });
    const ownerId = (mine.json() as FullNote).collaborators.find((c) => c.role === 'owner')?.userId;
    const unseat = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${noteId}/collaborators/${ownerId}`,
      ...as(editor),
    });
    expect(unseat.statusCode).toBe(403);

    const remove = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${noteId}/collaborators/${third}`,
      ...as(editor),
    });
    expect(remove.statusCode).toBe(204);
    expect(await others()).toHaveLength(2);

    // The owner's switch holds for their notes, whoever does the sharing.
    const sharing = (sharingEnabled: boolean) =>
      t.app.inject({
        method: 'PATCH',
        url: '/api/settings',
        ...as(owner),
        payload: { sharingEnabled },
      });
    await sharing(false);
    const refused = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      ...as(editor),
      payload: { email: thirdEmail },
    });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe('forbidden');
    await sharing(true);
  });

  it('an editor cannot delete the note forever, trash it or merge it', async () => {
    const doomed = await createNote({ title: 'In the trash' });
    await share(doomed.id, 'limits-editor@example.com', 'collaborator');
    const trashed = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${doomed.id}/trash`,
      headers: { cookie: owner },
    });
    expect(trashed.statusCode).toBe(200);

    const forever = await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${doomed.id}`,
      headers: { cookie: editor },
    });
    expect(forever.statusCode).toBe(403);
    expect(forever.json().code).toBe('forbidden');

    // Merging a note you do not own, in either position, trashes nothing.
    const mine = await t.app.inject({
      method: 'POST',
      url: '/api/notes',
      headers: { cookie: editor },
      payload: { title: 'Editor own note' },
    });
    const ownId = (mine.json() as FullNote).id;
    for (const noteIds of [
      [noteId, ownId],
      [ownId, noteId],
    ]) {
      const merge = await t.app.inject({
        method: 'POST',
        url: '/api/notes/merge',
        headers: { cookie: editor },
        payload: { noteIds },
      });
      expect(merge.statusCode).toBe(403);
      expect(merge.json().code).toBe('forbidden');
    }

    const still = (id: string, cookie: string) =>
      t.app.inject({ method: 'GET', url: `/api/notes/${id}`, headers: { cookie } });
    expect((await still(noteId, owner)).json().trashedAt).toBeNull();
    expect((await still(ownId, editor)).json().trashedAt).toBeNull();
    // The trashed note survived the attempted purge.
    expect((await still(doomed.id, owner)).statusCode).toBe(200);
  });
});
