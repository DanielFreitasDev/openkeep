import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { linkPreviews } from '../../src/db/schema/attachments.js';
import { userSettings } from '../../src/db/schema/settings.js';
import { createJob, runTakeoutImport } from '../../src/modules/import-export/service.js';
import {
  annotationHashOf,
  normalizeUrl,
  urlHashOf,
} from '../../src/modules/link-preview/service.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const NO_QUOTA = { quotaBytes: null };
let stamp = Date.now() * 1000 + 500_000;

async function importNotes(t: TestApp, userId: string, notes: Record<string, unknown>[]) {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/openkeep-test-takeout`;
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `ann-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`);
  const out = fs.createWriteStream(target);
  const archive = new ZipArchive({ zlib: { level: 1 } });
  archive.pipe(out);
  notes.forEach((note, i) => {
    archive.append(JSON.stringify({ createdTimestampUsec: stamp++, ...note }), {
      name: `Takeout/Keep/n${i}.json`,
    });
  });
  await archive.finalize();
  await once(out, 'close');
  const key = t.storage.newKey('zip');
  await t.storage.write('exports', key, fs.readFileSync(target));
  const job = await createJob(t.db, userId, 'import', key);
  await runTakeoutImport(t.db, t.storage, job.id, NO_QUOTA);
}

describe('Takeout WEBLINK annotations fill the link previews', () => {
  let t: TestApp;
  let cookie: string;
  let userId: string;
  let strangerCookie: string;
  const enqueued: string[] = [];

  const preview = async (url: string, as = cookie) =>
    (
      await t.app.inject({
        method: 'GET',
        url: `/api/link-previews?url=${encodeURIComponent(url)}`,
        headers: { cookie: as },
      })
    ).json();

  beforeAll(async () => {
    t = await createTestApp({}, () => ({
      enqueueLinkPreview: async (url) => {
        enqueued.push(url);
      },
    }));
    cookie = await t.signUp('ann-owner@example.com', 'Owner');
    strangerCookie = await t.signUp('ann-stranger@example.com', 'Stranger');
    userId = (
      await t.app.inject({ method: 'GET', url: '/api/auth/get-session', headers: { cookie } })
    ).json().user.id;
  });
  afterAll(async () => {
    await t.close();
  });

  it('answers from what Keep recorded, with no fetch and no queued job', async () => {
    await importNotes(t, userId, [
      {
        title: 'Reading list',
        textContent: 'worth a look: https://blog.example.com/post#comments',
        annotations: [
          {
            source: 'WEBLINK',
            url: 'https://blog.example.com/post#comments',
            title: 'A very good post',
            description: 'Why it matters',
            imageUrl: 'https://cdn.example.com/cover.png',
          },
        ],
      },
    ]);

    // The chip asks for the URL exactly as the note's text has it.
    const got = await preview('https://blog.example.com/post#comments');
    expect(got).toEqual({
      url: 'https://blog.example.com/post',
      status: 'ok',
      title: 'A very good post',
      description: 'Why it matters',
      siteName: null,
      faviconUrl: null,
      imageUrl: 'https://cdn.example.com/cover.png',
    });
    expect(enqueued).toEqual([]);
  });

  it('keeps the owner’s annotation private: another account still gets its own fetch', async () => {
    const got = await preview('https://blog.example.com/post', strangerCookie);
    expect(got.status).toBe('pending');
    expect(got.title).toBeNull();
    expect(enqueued).toEqual(['https://blog.example.com/post']);
    // The shared cache holds nothing the archive claimed.
    const shared = await t.db
      .select()
      .from(linkPreviews)
      .where(eq(linkPreviews.urlHash, urlHashOf(normalizeUrl('https://blog.example.com/post'))));
    expect(shared.map((r) => r.status)).toEqual(['pending']);
  });

  it('falls back to live re-detection for links without annotations', async () => {
    enqueued.length = 0;
    await importNotes(t, userId, [
      { title: 'Plain link', textContent: 'see https://plain.example.com/page' },
      {
        title: 'Only a url',
        textContent: 'https://bare.example.com/x',
        annotations: [{ source: 'WEBLINK', url: 'https://bare.example.com/x' }],
      },
    ]);
    expect((await preview('https://plain.example.com/page')).status).toBe('pending');
    expect((await preview('https://bare.example.com/x')).status).toBe('pending');
    expect(enqueued).toEqual(['https://plain.example.com/page', 'https://bare.example.com/x']);
  });

  it('imports notes with malformed annotations without failing, storing nothing unsafe', async () => {
    enqueued.length = 0;
    await importNotes(t, userId, [
      { title: 'Junk A', textContent: 'a', annotations: 'WEBLINK' },
      { title: 'Junk B', textContent: 'b', annotations: [null, 7, {}, { source: 'WEBLINK' }] },
      {
        title: 'Junk C',
        textContent: 'https://ok.example.com/c',
        annotations: [
          { source: 'WEBLINK', url: 'javascript:alert(1)', title: 'x' },
          {
            source: 'WEBLINK',
            url: 'https://ok.example.com/c',
            title: 'Fine',
            imageUrl: 'javascript:1',
          },
        ],
      },
    ]);
    const list = (
      await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } })
    ).json() as { title: string }[];
    expect(
      list
        .filter((n) => n.title.startsWith('Junk'))
        .map((n) => n.title)
        .sort(),
    ).toEqual(['Junk A', 'Junk B', 'Junk C']);
    const c = await preview('https://ok.example.com/c');
    expect(c).toMatchObject({ status: 'ok', title: 'Fine', imageUrl: null });
    const rows = await t.db.select().from(linkPreviews);
    expect(rows.some((r) => r.url.startsWith('javascript:'))).toBe(false);
    expect(enqueued).toEqual([]);
  });

  it('lets a live fetch win once the recorded data expires', async () => {
    const url = normalizeUrl('https://blog.example.com/post');
    await t.db
      .update(linkPreviews)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(linkPreviews.urlHash, annotationHashOf(userId, url)));
    const got = await preview('https://blog.example.com/post');
    // Back to the shared cache (where the stranger's earlier request is pending).
    expect(got).toMatchObject({ status: 'pending', title: null });
  });

  it('still honours the rich-previews switch', async () => {
    await t.db
      .update(userSettings)
      .set({ richLinkPreviews: false })
      .where(eq(userSettings.userId, userId));
    const got = await preview('https://ok.example.com/c');
    expect(got.status).toBe('disabled');
    expect(got.title).toBeNull();
  });
});
