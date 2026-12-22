import { readFileSync } from 'node:fs';
import type { Attachment, FullNote, ImageTextResult, InstanceMeta } from '@openkeep/shared';
import { newId } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { attachments } from '../../src/db/schema/attachments.js';
import type { MediaEngines } from '../../src/modules/media-text/engines.js';
import { claimBacklog, mediaTextJob } from '../../src/modules/media-text/service.js';
import { Realtime } from '../../src/realtime/registry.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/media/${name}`, import.meta.url));

/** A canned WAV: 0.1 s of silence, enough for the sniffer to call it audio. */
function silentWav(): Buffer {
  const samples = 1600;
  const data = Buffer.alloc(samples * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

function multipart(fileBuf: Buffer, filename: string, contentType: string) {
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

/**
 * Stand-in engines: each test says what the next picture "reads" by assigning
 * `ocr.recognize`, and what a recording says through `transcript`.
 */
class FakeEngines implements MediaEngines {
  transcript = 'hello from the recording';
  transcribeFails = false;
  ocr: { languages: string[]; recognize: (image: Buffer) => Promise<string> } = {
    languages: ['eng'],
    recognize: async () => '',
  };
  transcriber = {
    transcribe: async () => {
      if (this.transcribeFails) throw new Error('whisper is down');
      return this.transcript;
    },
  };
}

describe('media text (OCR + transcription)', () => {
  let t: TestApp;
  let owner: string;
  let stranger: string;
  const engines = new FakeEngines();
  let queued: string[] = [];
  const realtime = new Realtime();
  const events: { users: string[]; type: string; payload: unknown }[] = [];

  /** Run what the routes queued, the way the pg-boss worker would. */
  const drain = async () => {
    const ids = queued;
    queued = [];
    for (const id of ids) await mediaTextJob(t.db, t.storage, engines, id, realtime);
  };

  beforeAll(async () => {
    t = await createTestApp({}, () => ({
      realtime,
      mediaText: {
        engines,
        enqueue: async (id) => {
          queued.push(id);
        },
      },
    }));
    const publish = realtime.publishToUsers.bind(realtime);
    realtime.publishToUsers = (users, event, origin) => {
      events.push({ users, type: event.type, payload: event.payload });
      publish(users, event, origin);
    };
    owner = await t.signUp('ocr-owner@example.com', 'Owner');
    stranger = await t.signUp('ocr-stranger@example.com', 'Stranger');
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(() => {
    engines.transcribeFails = false;
    events.length = 0;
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

  const uploadImage = async (noteId: string, buf: Buffer, cookie = owner) => {
    const { payload, headers } = multipart(buf, 'x.png', 'image/png');
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/attachments`,
      headers: { ...headers, cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as Attachment;
  };

  const uploadAudio = async (noteId: string, cookie = owner) => {
    const { payload, headers } = multipart(silentWav(), 'r.wav', 'audio/wav');
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/audio`,
      headers: { ...headers, cookie },
      payload,
    });
    expect(res.statusCode).toBe(201);
    return res.json() as Attachment;
  };

  const search = async (q: string, cookie = owner) => {
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/search?q=${encodeURIComponent(q)}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as FullNote[]).map((n) => n.id);
  };

  const grab = (noteId: string, cookie = owner) =>
    t.app.inject({ method: 'POST', url: `/api/notes/${noteId}/image-text`, headers: { cookie } });

  const getNote = async (id: string, cookie = owner) => {
    const res = await t.app.inject({ method: 'GET', url: `/api/notes/${id}`, headers: { cookie } });
    return res.json() as FullNote;
  };

  it('says in /api/meta which engines this instance runs', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/meta' });
    expect((res.json() as InstanceMeta).media).toEqual({ ocr: true, transcription: true });
  });

  it('queues an uploaded image, reads it, and the note is found by a word inside it', async () => {
    const note = await createNote({ title: 'Receipt' });
    events.length = 0;
    engines.ocr.recognize = async () =>
      '  OKP teste OCR \n\n Café com pão de queijo\nAçúcar, maçã e feijão\f\n';
    const att = await uploadImage(note.id, fixture('ocr-pt.png'));
    expect(att.textStatus).toBe('pending');
    expect(att.text).toBeNull();
    expect(queued).toEqual([att.id]);
    // "added" is announced before the read can possibly finish.
    expect(events.map((e) => e.type)).toEqual(['attachment.added']);

    await drain();
    const read = (await getNote(note.id)).attachments[0]!;
    expect(read.textStatus).toBe('done');
    // One line per line read, blank lines and stray spaces gone, accents kept.
    expect(read.text).toBe('OKP teste OCR\nCafé com pão de queijo\nAçúcar, maçã e feijão');
    const updated = events.find((e) => e.type === 'attachment.updated');
    expect(updated?.users).toHaveLength(1);
    expect(updated?.payload).toMatchObject({ noteId: note.id, attachment: { textStatus: 'done' } });

    // Accent-insensitive, prefix, and only inside the image.
    expect(await search('acucar')).toContain(note.id);
    expect(await search('feijão')).toContain(note.id);
    expect(await search('queij')).toContain(note.id);
    expect(await search('Receipt')).toContain(note.id);
  });

  it('queues one read per stored upload, however often the same upload is retried', async () => {
    const note = await createNote({ title: 'Retried upload' });
    const post = (id: string) => {
      const { payload, headers } = multipart(fixture('ocr-search.png'), 'x.png', 'image/png');
      return t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/attachments?id=${id}`,
        headers: { ...headers, cookie: owner },
        payload,
      });
    };
    queued = [];

    // A retry after a lost response gets the stored row back and queues nothing.
    const id = newId();
    expect((await post(id)).statusCode).toBe(201);
    expect((await post(id)).statusCode).toBe(200);
    expect(queued).toEqual([id]);

    // Two attempts racing past the replay check still queue one read.
    queued = [];
    const raced = newId();
    const answers = await Promise.all([post(raced), post(raced)]);
    expect(answers.map((r) => r.statusCode).every((c) => c === 200 || c === 201)).toBe(true);
    expect(queued).toEqual([raced]);
    queued = [];
  });

  it('never answers another account with the words of a picture it cannot see', async () => {
    const note = await createNote({ title: 'Private scan' });
    engines.ocr.recognize = async () => 'Xilofone azulado';
    await uploadImage(note.id, fixture('ocr-search.png'));
    await drain();
    expect(await search('xilofone')).toContain(note.id);
    expect(await search('xilofone', stranger)).not.toContain(note.id);
    // Nor through the action: a non-member is told the note does not exist.
    expect((await grab(note.id, stranger)).statusCode).toBe(404);
  });

  it('grabs the text of every image in display order, reading any not read yet', async () => {
    const note = await createNote({ title: 'Two pictures' });
    const texts = ['first picture\nsecond line', 'third line'];
    let call = 0;
    engines.ocr.recognize = async () => texts[call++] ?? '';
    const a = await uploadImage(note.id, fixture('ocr-pt.png'));
    const b = await uploadImage(note.id, fixture('ocr-search.png'));
    queued = []; // the worker never ran: the action must read them itself
    const res = await grab(note.id);
    expect(res.statusCode).toBe(200);
    expect((res.json() as ImageTextResult).images).toEqual([
      { attachmentId: a.id, text: 'first picture\nsecond line' },
      { attachmentId: b.id, text: 'third line' },
    ]);
    // Read once: repeating the action answers from the stored text.
    engines.ocr.recognize = async () => {
      throw new Error('must not be called again');
    };
    const again = await grab(note.id);
    expect(again.statusCode).toBe(200);
    expect((again.json() as ImageTextResult).images.map((i) => i.text)).toEqual([
      'first picture\nsecond line',
      'third line',
    ]);
    // Grabbing writes nothing to the note: the client inserts through the edit path.
    expect((await getNote(note.id)).bodyHtml).toBe('');
  });

  it('reads drawings too, a drawing over a photo in the photo’s place', async () => {
    const note = await createNote({ title: 'Ink' });
    engines.ocr.recognize = async () => 'photo words';
    const photo = await uploadImage(note.id, fixture('ocr-pt.png'));
    const other = await uploadImage(note.id, fixture('ocr-search.png'));
    await drain();
    const drawingField = {
      version: 1,
      width: 600,
      height: 400,
      background: 'none',
      strokes: [{ tool: 'pen', color: '#000000', size: 4, points: [1, 1, 40, 40] }],
      photoAttachmentId: photo.id,
    };
    const boundary = '----okdrawing';
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/drawings`,
      headers: { cookie: owner, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload: Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="drawing"\r\n\r\n${JSON.stringify(drawingField)}\r\n` +
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="drawing.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        fixture('no-text.png'),
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]),
    });
    expect(res.statusCode).toBe(201);
    const ink = res.json() as Attachment;
    // The drawing is read now, every time: its strokes change with each save.
    let reads = 0;
    engines.ocr.recognize = async () => {
      reads += 1;
      return ' handwriting \n';
    };
    const grabbed = await grab(note.id);
    expect(grabbed.statusCode).toBe(200);
    expect((grabbed.json() as ImageTextResult).images).toEqual([
      { attachmentId: ink.id, text: 'handwriting' },
      { attachmentId: other.id, text: 'photo words' },
    ]);
    expect(reads).toBe(1);
  });

  it('answers an image without text with an empty string, not an error', async () => {
    const note = await createNote({ title: 'Blank' });
    engines.ocr.recognize = async () => '\f';
    const att = await uploadImage(note.id, fixture('no-text.png'));
    const res = await grab(note.id);
    expect(res.statusCode).toBe(200);
    expect((res.json() as ImageTextResult).images).toEqual([{ attachmentId: att.id, text: '' }]);
  });

  it('records an engine failure on the row, and the action reports it as 502', async () => {
    const note = await createNote({ title: 'Broken engine' });
    engines.ocr.recognize = async () => {
      throw new Error('tesseract crashed');
    };
    const att = await uploadImage(note.id, fixture('ocr-pt.png'));
    await drain();
    expect((await getNote(note.id)).attachments[0]?.textStatus).toBe('failed');

    const res = await grab(note.id);
    expect(res.statusCode).toBe(502);
    expect(res.json().code).toBe('media_text_failed');

    // The engine recovers: the action reads the failed image again.
    engines.ocr.recognize = async () => 'recovered words';
    const ok = await grab(note.id);
    expect((ok.json() as ImageTextResult).images).toEqual([
      { attachmentId: att.id, text: 'recovered words' },
    ]);
    expect(await search('recovered')).toContain(note.id);
  });

  it('drops the words from search when the image is deleted', async () => {
    const note = await createNote({ title: 'Short-lived' });
    engines.ocr.recognize = async () => 'Quiabo 2026';
    const att = await uploadImage(note.id, fixture('ocr-search.png'));
    await drain();
    expect(await search('quiabo')).toContain(note.id);
    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${att.id}`,
      headers: { cookie: owner },
    });
    expect(del.statusCode).toBe(204);
    expect(await search('quiabo')).not.toContain(note.id);
  });

  it('lets only editors grab, and not in the trash', async () => {
    const note = await createNote({ title: 'Shared to view' });
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: owner },
      payload: { email: 'ocr-stranger@example.com', role: 'viewer' },
    });
    engines.ocr.recognize = async () => 'shared words';
    await uploadImage(note.id, fixture('ocr-search.png'));
    await drain();
    // A viewer sees the picture, so its words find the note for them too.
    expect(await search('shared', stranger)).toContain(note.id);
    expect((await grab(note.id, stranger)).statusCode).toBe(403);

    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/trash`,
      headers: { cookie: owner },
    });
    expect((await grab(note.id)).statusCode).toBe(409);
  });

  it('keeps the words with a copy of the note, and out of a public link', async () => {
    const note = await createNote({ title: 'Copied' });
    engines.ocr.recognize = async () => 'Pitanga';
    await uploadImage(note.id, fixture('ocr-search.png'));
    await drain();
    const copy = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/copy`,
      headers: { cookie: owner },
    });
    const copied = copy.json() as FullNote;
    expect(copied.attachments[0]?.text).toBe('Pitanga');
    expect(await search('pitanga')).toEqual(expect.arrayContaining([note.id, copied.id]));

    const link = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/share-link`,
      headers: { cookie: owner },
      payload: { expiresInDays: null },
    });
    const token = new URL(link.json().url as string).pathname.slice(3);
    const pub = await t.app.inject({ method: 'GET', url: `/api/public/notes/${token}` });
    expect(pub.json().attachments[0]).toMatchObject({ text: null, textStatus: null });
  });

  it('transcribes a recording, and retry and remove do what they say', async () => {
    const note = await createNote({ title: 'Voice memo' });
    engines.transcript = 'Comprar abacaxi amanhã';
    const att = await uploadAudio(note.id);
    expect(att.textStatus).toBe('pending');
    await drain();
    let read = (await getNote(note.id)).attachments[0]!;
    expect(read).toMatchObject({ textStatus: 'done', text: 'Comprar abacaxi amanhã' });
    expect(await search('abacaxi')).toContain(note.id);

    const removed = await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${att.id}/transcript`,
      headers: { cookie: owner },
    });
    expect(removed.json()).toMatchObject({ textStatus: 'removed', text: null });
    expect(await search('abacaxi')).not.toContain(note.id);
    // The background pass leaves a removed transcript alone.
    expect(await claimBacklog(t.db, engines, 100)).not.toContain(att.id);

    engines.transcribeFails = true;
    const retry = await t.app.inject({
      method: 'POST',
      url: `/api/attachments/${att.id}/transcript`,
      headers: { cookie: owner },
    });
    expect(retry.statusCode).toBe(202);
    expect(retry.json()).toMatchObject({ textStatus: 'pending' });
    await drain();
    read = (await getNote(note.id)).attachments[0]!;
    expect(read.textStatus).toBe('failed');

    engines.transcribeFails = false;
    await t.app.inject({
      method: 'POST',
      url: `/api/attachments/${att.id}/transcript`,
      headers: { cookie: owner },
    });
    await drain();
    expect((await getNote(note.id)).attachments[0]?.text).toBe('Comprar abacaxi amanhã');

    // Somebody else's recording is not theirs to touch.
    const foreign = await t.app.inject({
      method: 'DELETE',
      url: `/api/attachments/${att.id}/transcript`,
      headers: { cookie: stranger },
    });
    expect(foreign.statusCode).toBe(404);
  });

  it('refuses a transcript action on a picture', async () => {
    const note = await createNote({ title: 'Not audio' });
    engines.ocr.recognize = async () => '';
    const att = await uploadImage(note.id, fixture('no-text.png'));
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/attachments/${att.id}/transcript`,
      headers: { cookie: owner },
    });
    expect(res.statusCode).toBe(400);
  });

  it('the background pass picks up what nobody queued, and a stale pending read', async () => {
    const note = await createNote({ title: 'Imported' });
    engines.ocr.recognize = async () => 'backlog words';
    const att = await uploadImage(note.id, fixture('ocr-search.png'));
    queued = [];
    // As an import leaves it: never attempted.
    await t.db
      .update(attachments)
      .set({ textStatus: null, textUpdatedAt: null })
      .where(eq(attachments.id, att.id));
    const ids = await claimBacklog(t.db, engines, 100);
    expect(ids).toContain(att.id);
    // Claimed rows are pending now, so the next pass does not queue them twice.
    expect(await claimBacklog(t.db, engines, 100)).not.toContain(att.id);
    // …until the claim is half an hour old with no answer (the worker died).
    const later = new Date(Date.now() + 31 * 60 * 1000);
    expect(await claimBacklog(t.db, engines, 100, later)).toContain(att.id);
    await mediaTextJob(t.db, t.storage, engines, att.id, realtime);
    expect(await search('backlog')).toContain(note.id);
  });
});

describe('media text on an instance without engines', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('no-ocr@example.com', 'Plain');
  });
  afterAll(async () => {
    await t.close();
  });

  it('offers nothing, queues nothing, and the action says why', async () => {
    const meta = await t.app.inject({ method: 'GET', url: '/api/meta' });
    expect((meta.json() as InstanceMeta).media).toEqual({ ocr: false, transcription: false });

    const note = (
      await t.app.inject({ method: 'POST', url: '/api/notes', headers: { cookie }, payload: {} })
    ).json() as FullNote;
    const { payload, headers } = multipart(fixture('ocr-pt.png'), 'x.png', 'image/png');
    const up = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/attachments`,
      headers: { ...headers, cookie },
      payload,
    });
    expect(up.json()).toMatchObject({ text: null, textStatus: null });
    const res = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/image-text`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('media_text_unavailable');
  });
});
