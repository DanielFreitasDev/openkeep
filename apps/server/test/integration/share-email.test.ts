import type { AddressInfo } from 'node:net';
import type { FullNote } from '@openkeep/shared';
import type { ParsedMail } from 'mailparser';
import { simpleParser } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMailer } from '../../src/lib/mailer.js';
import type { ShareEmailJob } from '../../src/modules/sharing/email.js';
import { buildShareEmail, sendShareEmailJob } from '../../src/modules/sharing/email.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

/**
 * SHARE-04: a new collaborator gets Keep's "Note shared with you" email, but
 * only from an instance with outbound SMTP. The relay is a local sink on a
 * random port: nothing ever leaves the machine.
 */

interface Sink {
  port: number;
  messages: ParsedMail[];
  envelopes: string[][];
  /** Reject the next N transactions with a temporary failure. */
  failNext: number;
  close: () => Promise<void>;
}

async function startSink(): Promise<Sink> {
  const sink: Sink = {
    port: 0,
    messages: [],
    envelopes: [],
    failNext: 0,
    close: async () => {},
  };
  const server = new SMTPServer({
    disabledCommands: ['AUTH', 'STARTTLS'],
    logger: false,
    onData(stream, session, callback) {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        if (sink.failNext > 0) {
          sink.failNext--;
          const err = new Error('try again later') as Error & { responseCode: number };
          err.responseCode = 451;
          callback(err);
          return;
        }
        sink.envelopes.push(session.envelope.rcptTo.map((r) => r.address));
        simpleParser(Buffer.concat(chunks))
          .then((parsed) => {
            sink.messages.push(parsed);
            callback();
          })
          .catch(callback);
      });
    },
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  sink.port = (server.server.address() as AddressInfo).port;
  sink.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return sink;
}

const until = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};

describe('share notification email', () => {
  let sink: Sink;
  let t: TestApp;
  let owner: string;
  let bia: string;
  const jobs: ShareEmailJob[] = [];
  const failures: unknown[] = [];

  beforeAll(async () => {
    sink = await startSink();
    t = await createTestApp(
      {
        SMTP_URL: `smtp://127.0.0.1:${sink.port}`,
        SMTP_FROM: 'OpenKeep <keep@openkeep.test>',
        SMTP_CONNECT_TIMEOUT_SECONDS: '5',
        SMTP_TIMEOUT_SECONDS: '5',
        APP_URL: 'https://keep.example.test',
      },
      ({ db, config }) => {
        const mailer = createMailer(config)!;
        return {
          // pg-boss stands in as "run it now"; a failure is kept, as pg-boss would retry it.
          enqueueShareEmail: async (job) => {
            jobs.push(job);
            await sendShareEmailJob(db, mailer, config, job).catch((err) => failures.push(err));
          },
        };
      },
    );
    owner = await t.signUp('ana@example.test', 'Ana Souza');
    bia = await t.signUp('bia@example.test', 'Bia');
    // Bia's browser runs in Portuguese.
    await t.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: { cookie: bia },
      payload: { language: 'pt-BR' },
    });
    await t.signUp('carl@example.test', 'Carl');
  });
  afterAll(async () => {
    await t.close();
    await sink.close();
  });

  const createNote = async (payload: Record<string, unknown>) =>
    (
      await t.app.inject({ method: 'POST', url: '/api/notes', headers: { cookie: owner }, payload })
    ).json() as FullNote;

  const share = (noteId: string, email: string) =>
    t.app.inject({
      method: 'POST',
      url: `/api/notes/${noteId}/collaborators`,
      headers: { cookie: owner },
      payload: { email },
    });

  it('sends one message with Keep’s pt-BR wording, the title and a link to it', async () => {
    const note = await createNote({ title: 'Mercado', bodyHtml: '<p>arroz</p><p>feijão</p>' });
    const before = sink.messages.length;
    expect((await share(note.id, 'bia@example.test')).statusCode).toBe(201);
    await until(() => sink.messages.length > before);
    await new Promise((r) => setTimeout(r, 200));
    expect(sink.messages.length).toBe(before + 1);

    const mail = sink.messages.at(-1)!;
    expect(sink.envelopes.at(-1)).toEqual(['bia@example.test']);
    // The sender's "via" follows the sender's language (Ana has none: English).
    expect(mail.from?.value[0]).toEqual({
      name: 'Ana Souza (via OpenKeep)',
      address: 'keep@openkeep.test',
    });
    expect(mail.replyTo?.value[0]).toEqual({ name: 'Ana Souza', address: 'ana@example.test' });
    // Keep quotes a titled note's title after the subject.
    expect(mail.subject).toBe('Nota compartilhada com você: "Mercado"');
    expect(mail.text).toContain('Ana Souza (ana@example.test) compartilhou uma nota com você.');
    expect(mail.text).toContain('Mercado');
    // Keep shows the title alone; the body stays behind the link.
    expect(mail.text).not.toContain('arroz');
    expect(mail.text).toContain('OpenKeep: registre suas ideias, onde quer que esteja.');
    expect(mail.html).toContain(`href="https://keep.example.test/#NOTE/${note.id}"`);
    expect(mail.html).toContain('Abrir no OpenKeep');
    expect(mail.html).toContain(
      'Ana Souza (<a href="mailto:ana@example.test">ana@example.test</a>) compartilhou uma nota com você.',
    );
    expect(mail.html).toContain('src="https://keep.example.test/pwa-192.png"');
  });

  it('writes English by default and links a list as #LIST', async () => {
    const note = await createNote({
      type: 'list',
      title: 'Trip',
      items: [{ text: 'passport' }, { text: 'tickets', checked: true }],
    });
    const before = sink.messages.length;
    await share(note.id, 'carl@example.test');
    await until(() => sink.messages.length > before);
    const mail = sink.messages.at(-1)!;
    expect(mail.subject).toBe('Note shared with you: "Trip"');
    expect(mail.text).toContain('Ana Souza (ana@example.test) shared a note with you.');
    expect(mail.text).toContain('Open in OpenKeep: https://keep.example.test/#LIST/');
    expect(mail.text).toContain('OpenKeep Save your thoughts, wherever you are.');
    expect(mail.html).toContain(`/#LIST/${note.id}`);
  });

  it('names an untitled note by its first line, with the bare subject', async () => {
    const note = await createNote({ bodyHtml: '<p></p><p>Buy stamps</p><p>and envelopes</p>' });
    const before = sink.messages.length;
    await share(note.id, 'carl@example.test');
    await until(() => sink.messages.length > before);
    const mail = sink.messages.at(-1)!;
    expect(mail.subject).toBe('Note shared with you');
    expect(mail.text).toContain('Buy stamps');
    expect(mail.text).not.toContain('envelopes');
  });

  it('says "via" in the sender’s language and the rest in the recipient’s', async () => {
    const note = (
      await t.app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: bia },
        payload: { title: 'Lista' },
      })
    ).json() as FullNote;
    const before = sink.messages.length;
    await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: bia },
      payload: { email: 'carl@example.test' },
    });
    await until(() => sink.messages.length > before);
    const mail = sink.messages.at(-1)!;
    expect(mail.from?.value[0]?.name).toBe('Bia (pelo OpenKeep)');
    expect(mail.subject).toBe('Note shared with you: "Lista"');
    expect(mail.text).toContain('Bia (bia@example.test) shared a note with you.');
  });

  it('comes from whoever shared the note, when that is not its owner', async () => {
    const note = await createNote({ title: 'Passed on' });
    await share(note.id, 'bia@example.test');
    const before = sink.messages.length;
    const passed = await t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/collaborators`,
      headers: { cookie: bia },
      payload: { email: 'carl@example.test' },
    });
    expect(passed.statusCode).toBe(201);
    await until(() => sink.messages.length > before);
    const mail = sink.messages.at(-1)!;
    expect(mail.text).toContain('Bia (bia@example.test) shared a note with you.');
    expect(mail.replyTo?.value[0]?.address).toBe('bia@example.test');
  });

  it('escapes the note’s text in the html part', async () => {
    const note = await createNote({ title: '<img src=x onerror=alert(1)>', bodyHtml: '' });
    const before = sink.messages.length;
    await share(note.id, 'bia@example.test');
    await until(() => sink.messages.length > before);
    expect(sink.messages.at(-1)!.html).not.toContain('<img src=x');
  });

  it('sends nothing for a refused share, or to someone removed before the job ran', async () => {
    const note = await createNote({ title: 'Nope' });
    const before = sink.messages.length;
    const jobsBefore = jobs.length;
    expect((await share(note.id, 'nobody@example.test')).statusCode).toBe(404);
    expect(jobs.length).toBe(jobsBefore);

    // The job runs after the person was removed again: it reads that and skips.
    await share(note.id, 'carl@example.test');
    await until(() => sink.messages.length > before);
    const sent = sink.messages.length;
    const job = jobs.at(-1)!;
    const carlId = job.recipientId;
    await t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}/collaborators/${carlId}`,
      headers: { cookie: owner },
    });
    const mailer = createMailer(t.config)!;
    expect(await sendShareEmailJob(t.db, mailer, t.config, job)).toBe('skipped');
    expect(sink.messages.length).toBe(sent);
  });

  it('a relay failure throws, so the queue retries it', async () => {
    const note = await createNote({ title: 'Retry me' });
    const failuresBefore = failures.length;
    sink.failNext = 1;
    await share(note.id, 'bia@example.test');
    expect(failures.length).toBe(failuresBefore + 1);
    // The retry goes through.
    const before = sink.messages.length;
    const mailer = createMailer(t.config)!;
    expect(await sendShareEmailJob(t.db, mailer, t.config, jobs.at(-1)!)).toBe('sent');
    expect(sink.messages.length).toBe(before + 1);
  });
});

describe('share notification email without SMTP', () => {
  it('queues and sends nothing when the instance has no outbound mail', async () => {
    const sink = await startSink();
    // No SMTP_URL: the app is built exactly as index.ts builds it (no enqueue function).
    const t = await createTestApp();
    try {
      expect(createMailer(t.config)).toBeNull();
      const owner = await t.signUp('solo@example.test', 'Solo');
      await t.signUp('peer@example.test', 'Peer');
      const note = (
        await t.app.inject({
          method: 'POST',
          url: '/api/notes',
          headers: { cookie: owner },
          payload: { title: 'Quiet' },
        })
      ).json() as FullNote;
      const res = await t.app.inject({
        method: 'POST',
        url: `/api/notes/${note.id}/collaborators`,
        headers: { cookie: owner },
        payload: { email: 'peer@example.test' },
      });
      expect(res.statusCode).toBe(201);
      await new Promise((r) => setTimeout(r, 300));
      expect(sink.messages).toHaveLength(0);
    } finally {
      await t.close();
      await sink.close();
    }
  });
});

describe('buildShareEmail', () => {
  const input = {
    ownerName: '',
    ownerEmail: 'x@example.test',
    ownerLanguage: null,
    recipientEmail: 'y@example.test',
    language: 'es',
    title: '',
    text: 'a'.repeat(5000),
    link: 'https://k.test/#NOTE/1',
    appUrl: 'https://k.test/',
    from: 'keep@k.test',
  };
  it('falls back to the address for a nameless owner and caps the note’s line', () => {
    const m = buildShareEmail(input);
    expect(m.from.name).toBe('x@example.test (via OpenKeep)');
    expect(m.replyTo).toEqual({ name: 'x@example.test', address: 'x@example.test' });
    expect(m.subject).toBe('Nota compartida contigo');
    expect(m.text).toContain(`${'a'.repeat(100)}…`);
    expect(m.text).not.toContain('a'.repeat(101));
    expect(m.html).toContain('href="https://k.test"');
  });

  it('keeps Keep’s English and Portuguese wording, character for character', () => {
    const en = buildShareEmail({ ...input, ownerName: 'Pat', language: 'en', title: 'T' });
    expect(en.subject).toBe('Note shared with you: "T"');
    expect(en.html).toContain('>Open in OpenKeep</a>');
    expect(en.html).toContain('>OpenKeep</span> Save your thoughts, wherever you are.</a>');
    const pt = buildShareEmail({
      ...input,
      ownerName: 'Pat',
      ownerLanguage: 'pt-BR',
      language: 'pt-BR',
      title: 'T',
    });
    expect(pt.from.name).toBe('Pat (pelo OpenKeep)');
    expect(pt.subject).toBe('Nota compartilhada com você: "T"');
    expect(pt.html).toContain('>Abrir no OpenKeep</a>');
    expect(pt.html).toContain('>OpenKeep</span>: registre suas ideias, onde quer que esteja.</a>');
  });
});
