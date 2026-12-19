import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { EmailToNote, FullNote, InboundEmailResult, WsEvent } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { user } from '../../src/db/schema/auth.js';
import { inboundMessages } from '../../src/db/schema/inbound-email.js';
import { pruneInboundMessages } from '../../src/modules/inbound-email/service.js';
import type { SmtpReceiver } from '../../src/modules/inbound-email/smtp.js';
import { startSmtpReceiver } from '../../src/modules/inbound-email/smtp.js';
import type { TestApp } from './harness.js';
import { createTestApp } from './harness.js';

const DOMAIN = 'notes.example.test';
const MB = 1024 * 1024;

/** What nodemailer reports when the receiver says no. */
interface SmtpFailure {
  responseCode: number;
  command: string;
}

interface Mail {
  from?: string;
  to?: string | string[];
  subject?: string;
  text?: string;
  html?: string;
  messageId?: string;
  headers?: Record<string, string>;
  attachments?: { filename: string; content: Buffer; contentType?: string; cid?: string }[];
}

async function sendMail(port: number, mail: Mail): Promise<void> {
  const transport = nodemailer.createTransport({
    host: '127.0.0.1',
    port,
    secure: false,
    ignoreTLS: true,
    connectionTimeout: 5_000,
    socketTimeout: 15_000,
  });
  const to = Array.isArray(mail.to) ? mail.to : [mail.to ?? ''];
  try {
    await transport.sendMail({
      envelope: { from: mail.from ?? 'sender@example.org', to },
      from: mail.from ?? 'sender@example.org',
      to,
      ...(mail.subject !== undefined ? { subject: mail.subject } : {}),
      ...(mail.text !== undefined ? { text: mail.text } : {}),
      ...(mail.html !== undefined ? { html: mail.html } : {}),
      ...(mail.messageId !== undefined ? { messageId: mail.messageId } : {}),
      ...(mail.headers ? { headers: mail.headers } : {}),
      ...(mail.attachments ? { attachments: mail.attachments } : {}),
    });
  } finally {
    transport.close();
  }
}

/** The failure a refused delivery surfaces as, or a thrown assertion when it was accepted. */
async function sendExpectingRefusal(port: number, mail: Mail): Promise<SmtpFailure> {
  try {
    await sendMail(port, mail);
  } catch (err) {
    return err as SmtpFailure;
  }
  throw new Error('the receiver accepted a message it should have refused');
}

const redPng = () =>
  sharp({ create: { width: 24, height: 24, channels: 3, background: '#d33' } })
    .png()
    .toBuffer();

/** Incompressible pixels: a PNG that really weighs what the test says it does. */
const noisePng = (side: number) =>
  sharp(randomBytes(side * side * 3), { raw: { width: side, height: side, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();

interface Harness {
  t: TestApp;
  receiver: SmtpReceiver;
  events: WsEvent[];
  webhookJobs: { event: string; noteId: string }[];
}

async function boot(env: Partial<NodeJS.ProcessEnv> = {}): Promise<Harness> {
  const webhookJobs: Harness['webhookJobs'] = [];
  const t = await createTestApp(
    {
      INBOUND_EMAIL_DOMAIN: DOMAIN,
      INBOUND_SMTP_ENABLED: 'true',
      INBOUND_EMAIL_MAX_SIZE_MB: '1',
      ...env,
    },
    () => ({ enqueueWebhook: async (job) => void webhookJobs.push(job) }),
  );
  // The registry has two readers (sockets and webhooks): this is a third, to see what was announced.
  const events: WsEvent[] = [];
  const dispatch = t.app.realtime.onPublish;
  t.app.realtime.onPublish = (userIds, event) => {
    events.push(event);
    dispatch?.(userIds, event);
  };
  const receiver = await startSmtpReceiver(
    {
      db: t.db,
      storage: t.storage,
      realtime: t.app.realtime,
      config: t.config,
      log: t.app.log,
    },
    { host: '127.0.0.1', port: 0 },
  );
  return { t, receiver, events, webhookJobs };
}

async function shutdown(h: Harness): Promise<void> {
  await h.receiver.close();
  await h.t.close();
}

const enable = async (t: TestApp, cookie: string) => {
  const res = await t.app.inject({
    method: 'POST',
    url: '/api/email-to-note',
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as EmailToNote;
};

const listNotes = async (t: TestApp, cookie: string) => {
  const res = await t.app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
  return res.json() as FullNote[];
};

describe('note by email — SMTP receiver', () => {
  let h: Harness;
  let cookie: string;
  let address: string;
  const email = 'ana@example.org';

  beforeAll(async () => {
    h = await boot();
    cookie = await h.t.signUp(email, 'Ana');
    address = (await enable(h.t, cookie)).address ?? '';
  });
  afterAll(async () => {
    await shutdown(h);
  });

  const notes = () => listNotes(h.t, cookie);
  const titles = async () => (await notes()).map((n) => n.title);

  it('turns an accepted message into an owned note, announced like any other', async () => {
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Buy oat milk',
      text: 'Two cartons.\nThe barista kind.',
      messageId: '<accepted-1@example.org>',
    });

    const all = await notes();
    const note = all.find((n) => n.title === 'Buy oat milk');
    expect(note).toBeDefined();
    expect(note?.role).toBe('owner');
    expect(note?.type).toBe('text');
    expect(note?.bodyHtml).toBe('<p>Two cartons.</p><p>The barista kind.</p>');

    // Same service path as a note made in the browser: realtime event + webhook.
    const added = h.events.find((e) => e.type === 'note.added' && e.payload.note.id === note?.id);
    expect(added).toBeDefined();
    expect(h.webhookJobs).toEqual([]); // no endpoint yet…
    const hook = await h.t.app.inject({
      method: 'POST',
      url: '/api/webhooks',
      headers: { cookie },
      payload: { url: 'https://example.com/hook', events: ['note.created'] },
    });
    expect(hook.statusCode).toBe(201);
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Fires a webhook',
      text: 'x',
      messageId: '<accepted-2@example.org>',
    });
    // Fan-out is fire-and-forget by design: wait for the effect.
    await vi.waitFor(() => expect(h.webhookJobs.map((j) => j.event)).toEqual(['note.created']));
  });

  it('prefers text/plain over HTML and drops a signature after "-- "', async () => {
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Alternative',
      text: 'plain wins\n\n-- \nAna\nSent from my phone',
      html: '<p><b>html loses</b></p>',
      messageId: '<alt-1@example.org>',
    });
    const note = (await notes()).find((n) => n.title === 'Alternative');
    expect(note?.bodyHtml).toBe('<p>plain wins</p>');
  });

  it('sanitizes HTML-only mail through the note sanitizer', async () => {
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Rich',
      html: [
        '<html><head><title>leaky title</title><style>p{color:red}</style></head><body>',
        '<div>First <b>bold</b></div><div>Second</div>',
        '<script>alert(1)</script>',
        '<img src="x" onerror="alert(2)">',
        '<a href="javascript:alert(3)">click</a> and <a href="https://example.com/a">link</a>',
        '</body></html>',
      ].join(''),
      messageId: '<html-1@example.org>',
    });
    const note = (await notes()).find((n) => n.title === 'Rich');
    expect(note).toBeDefined();
    const html = note?.bodyHtml ?? '';
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('href="https://example.com/a"');
    expect(html).not.toMatch(/script|onerror|javascript:|<img|leaky title|color:red|<div/i);
    // The two divs stay two lines instead of collapsing into "FirstboldSecond".
    expect(html).toMatch(/bold<\/strong><br\s*\/?>\s*Second/);
  });

  it('refuses a sender that is not on the allowed list, and says so only in the reply', async () => {
    const before = (await notes()).length;
    const failure = await sendExpectingRefusal(h.receiver.port, {
      from: 'stranger@example.net',
      to: address,
      subject: 'Spam',
      text: 'buy now',
      messageId: '<spam-1@example.net>',
    });
    expect(failure.responseCode).toBe(550);
    expect(failure.command).toBe('DATA');
    expect((await notes()).length).toBe(before);
  });

  it('refuses unknown, malformed and foreign-domain recipients at RCPT TO', async () => {
    const unknown = await sendExpectingRefusal(h.receiver.port, {
      to: `notes+${'a'.repeat(26)}@${DOMAIN}`,
      subject: 'x',
      text: 'x',
    });
    expect(unknown).toMatchObject({ responseCode: 550, command: 'RCPT TO' });

    const bareToken = await sendExpectingRefusal(h.receiver.port, {
      to: `${address.slice('notes+'.length)}`,
      subject: 'x',
      text: 'x',
    });
    expect(bareToken).toMatchObject({ responseCode: 550, command: 'RCPT TO' });

    // Not an open relay: someone else's domain is refused even with a valid-looking token.
    const foreign = await sendExpectingRefusal(h.receiver.port, {
      to: address.replace(DOMAIN, 'elsewhere.example'),
      subject: 'x',
      text: 'x',
    });
    expect(foreign).toMatchObject({ responseCode: 550, command: 'RCPT TO' });
  });

  it('creates exactly one note when the same Message-ID is delivered again', async () => {
    const mail: Mail = {
      from: email,
      to: address,
      subject: 'Delivered twice',
      text: 'once only',
      messageId: '<dup-1@example.org>',
    };
    await sendMail(h.receiver.port, mail);
    await sendMail(h.receiver.port, mail); // accepted (250): the sender must not retry forever
    expect((await titles()).filter((x) => x === 'Delivered twice')).toHaveLength(1);
  });

  it('stays idempotent when retries race each other', async () => {
    const mail: Mail = {
      from: email,
      to: address,
      subject: 'Raced',
      text: 'five at once',
      messageId: '<race-1@example.org>',
    };
    await Promise.all(Array.from({ length: 5 }, () => sendMail(h.receiver.port, mail)));
    expect((await titles()).filter((x) => x === 'Raced')).toHaveLength(1);
  });

  it('does not bring a deleted note back when the delivery is retried', async () => {
    const mail: Mail = {
      from: email,
      to: address,
      subject: 'Deleted later',
      text: 'bye',
      messageId: '<gone-1@example.org>',
    };
    await sendMail(h.receiver.port, mail);
    const note = (await notes()).find((n) => n.title === 'Deleted later');
    if (!note) throw new Error('note not created');
    await h.t.app.inject({
      method: 'POST',
      url: `/api/notes/${note.id}/trash`,
      headers: { cookie },
    });
    const gone = await h.t.app.inject({
      method: 'DELETE',
      url: `/api/notes/${note.id}`,
      headers: { cookie },
    });
    expect(gone.statusCode).toBe(204);

    await sendMail(h.receiver.port, mail);
    expect((await titles()).filter((x) => x === 'Deleted later')).toHaveLength(0);
  });

  it('keys a message without a Message-ID on its bytes', async () => {
    const raw = [
      `From: ${email}`,
      `To: ${address}`,
      'Subject: No id',
      'Date: Thu, 01 Jan 2026 10:00:00 +0000',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'same bytes, same note',
      '',
    ].join('\r\n');
    const transport = nodemailer.createTransport({
      host: '127.0.0.1',
      port: h.receiver.port,
      secure: false,
      ignoreTLS: true,
    });
    for (let i = 0; i < 2; i++) {
      await transport.sendMail({ envelope: { from: email, to: [address] }, raw });
    }
    transport.close();
    expect((await titles()).filter((x) => x === 'No id')).toHaveLength(1);
  });

  it('refuses a message with neither subject, text nor image', async () => {
    const failure = await sendExpectingRefusal(h.receiver.port, {
      from: email,
      to: address,
      text: '   \n  ',
      messageId: '<empty-1@example.org>',
    });
    expect(failure.responseCode).toBe(554);
  });

  it('keeps a message that has only a subject, or only a body', async () => {
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Subject only',
      messageId: '<so-1@example.org>',
    });
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      text: 'Body only, no subject',
      messageId: '<bo-1@example.org>',
    });
    const all = await notes();
    expect(all.find((n) => n.title === 'Subject only')?.bodyHtml).toBe('');
    expect(all.find((n) => n.bodyHtml === '<p>Body only, no subject</p>')?.title).toBe('');
  });

  it('refuses an oversized message with 552 and keeps nothing', async () => {
    const before = (await notes()).length;
    const failure = await sendExpectingRefusal(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Too big',
      text: 'x'.repeat(2 * MB),
      messageId: '<big-1@example.org>',
    });
    expect(failure.responseCode).toBe(552);
    expect((await notes()).length).toBe(before);
  });

  it('attaches image attachments, and leaves out embedded decoration and other files', async () => {
    const photo = await redPng();
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'With photo',
      text: 'see attached',
      messageId: '<img-1@example.org>',
      attachments: [
        { filename: 'photo.png', content: photo, contentType: 'image/png' },
        {
          filename: 'notes.pdf',
          content: Buffer.from('%PDF-1.4 fake'),
          contentType: 'application/pdf',
        },
        // Not an image whatever it claims: magic bytes decide, the note survives.
        { filename: 'liar.png', content: Buffer.from('not an image'), contentType: 'image/png' },
      ],
    });
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'With logo',
      html: '<p>hi</p><img src="cid:logo@x">',
      messageId: '<img-2@example.org>',
      attachments: [
        { filename: 'logo.png', content: photo, contentType: 'image/png', cid: 'logo@x' },
      ],
    });

    const all = await notes();
    const withPhoto = all.find((n) => n.title === 'With photo');
    expect(withPhoto?.attachments).toHaveLength(1);
    expect(withPhoto?.attachments[0]?.kind).toBe('image');
    const withLogo = all.find((n) => n.title === 'With logo');
    expect(withLogo?.attachments).toHaveLength(0);
  });

  it('accepts a message that is nothing but a photo', async () => {
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      messageId: '<img-3@example.org>',
      attachments: [{ filename: 'p.png', content: await redPng(), contentType: 'image/png' }],
    });
    const all = await notes();
    const only = all.find((n) => n.title === '' && n.attachments.length === 1);
    expect(only).toBeDefined();
  });

  it('delivers one message to every account it addresses', async () => {
    const otherCookie = await h.t.signUp('bia@example.org', 'Bia');
    const other = (await enable(h.t, otherCookie)).address ?? '';
    // Bia allows Ana as a sender too.
    const set = await h.t.app.inject({
      method: 'PUT',
      url: '/api/email-to-note/senders',
      headers: { cookie: otherCookie },
      payload: { senders: ['bia@example.org', email] },
    });
    expect(set.statusCode).toBe(200);

    await sendMail(h.receiver.port, {
      from: email,
      to: [address, other],
      subject: 'For both',
      text: 'shared news',
      messageId: '<both-1@example.org>',
    });
    expect((await titles()).filter((x) => x === 'For both')).toHaveLength(1);
    expect((await listNotes(h.t, otherCookie)).filter((n) => n.title === 'For both')).toHaveLength(
      1,
    );
  });

  it('stops accepting mail when the address is rotated or switched off', async () => {
    const cookie2 = await h.t.signUp('rot@example.org', 'Rot');
    const first = (await enable(h.t, cookie2)).address ?? '';
    const rotated = await enable(h.t, cookie2);
    expect(rotated.address).not.toBe(first);
    // Rotating keeps the allowed senders.
    expect(rotated.senders).toEqual(['rot@example.org']);

    const old = await sendExpectingRefusal(h.receiver.port, {
      from: 'rot@example.org',
      to: first,
      subject: 'x',
      text: 'x',
    });
    expect(old).toMatchObject({ responseCode: 550, command: 'RCPT TO' });
    await sendMail(h.receiver.port, {
      from: 'rot@example.org',
      to: rotated.address ?? '',
      subject: 'new address works',
      text: 'x',
      messageId: '<rot-1@example.org>',
    });

    const off = await h.t.app.inject({
      method: 'DELETE',
      url: '/api/email-to-note',
      headers: { cookie: cookie2 },
    });
    expect((off.json() as EmailToNote).address).toBeNull();
    const refused = await sendExpectingRefusal(h.receiver.port, {
      from: 'rot@example.org',
      to: rotated.address ?? '',
      subject: 'x',
      text: 'x',
    });
    expect(refused).toMatchObject({ responseCode: 550, command: 'RCPT TO' });

    // Turning it back on keeps the senders and hands out a fresh address.
    const again = await enable(h.t, cookie2);
    expect(again.senders).toEqual(['rot@example.org']);
    expect(again.address).not.toBe(rotated.address);
  });

  it('does not offer STARTTLS without a certificate of its own, and has no AUTH', async () => {
    const { default: net } = await import('node:net');
    const reply = await new Promise<string>((resolve, reject) => {
      const socket = net.connect(h.receiver.port, '127.0.0.1');
      let data = '';
      socket.setTimeout(5_000, () => reject(new Error('timeout')));
      socket.on('data', (chunk) => {
        data += chunk.toString();
        if (data.includes('220') && !data.includes('EHLO')) socket.write('EHLO probe.test\r\n');
        if (/\r\n250 [^\r\n]*\r\n$/.test(data) || /250 8BITMIME/.test(data)) {
          socket.end();
          resolve(data);
        }
      });
      socket.on('error', reject);
    });
    expect(reply).not.toMatch(/STARTTLS/i);
    expect(reply).not.toMatch(/AUTH/i);
    expect(reply).toMatch(/SIZE 1048576/);
  });
});

describe('note by email — STARTTLS', () => {
  let t: TestApp;
  let receiver: SmtpReceiver;
  let dir: string;
  let cookie: string;
  let address: string;

  beforeAll(async () => {
    // Generated per run: no private key lives in the repository.
    dir = mkdtempSync(path.join(tmpdir(), 'openkeep-smtp-tls-'));
    const key = path.join(dir, 'key.pem');
    const cert = path.join(dir, 'cert.pem');
    execFileSync('openssl', [
      ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
      ...['-keyout', key, '-out', cert, '-days', '1', '-subj', `/CN=${DOMAIN}`],
    ]);
    t = await createTestApp({ INBOUND_EMAIL_DOMAIN: DOMAIN, INBOUND_SMTP_ENABLED: 'true' });
    receiver = await startSmtpReceiver(
      { db: t.db, storage: t.storage, realtime: t.app.realtime, config: t.config, log: t.app.log },
      { host: '127.0.0.1', port: 0, tlsKeyFile: key, tlsCertFile: cert },
    );
    cookie = await t.signUp('tls@example.org', 'Tls');
    address = (await enable(t, cookie)).address ?? '';
  });
  afterAll(async () => {
    await receiver.close();
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('offers STARTTLS with the operator certificate and takes mail over it', async () => {
    const transport = nodemailer.createTransport({
      host: '127.0.0.1',
      port: receiver.port,
      secure: false,
      requireTLS: true,
      tls: { rejectUnauthorized: false },
    });
    const info = await transport.sendMail({
      envelope: { from: 'tls@example.org', to: [address] },
      from: 'tls@example.org',
      to: address,
      subject: 'Encrypted in transit',
      text: 'via STARTTLS',
      messageId: '<tls-1@example.org>',
    });
    transport.close();
    expect(info.accepted).toEqual([address]);
    expect((await listNotes(t, cookie)).map((n) => n.title)).toEqual(['Encrypted in transit']);
  });
});

describe('note by email — account settings API', () => {
  let h: Harness;
  let cookie: string;

  beforeAll(async () => {
    h = await boot();
    cookie = await h.t.signUp('Mixed.Case@Example.org', 'Case');
  });
  afterAll(async () => {
    await shutdown(h);
  });

  it('starts off, then issues notes+<token>@domain with the account email as the only sender', async () => {
    const before = await h.t.app.inject({
      method: 'GET',
      url: '/api/email-to-note',
      headers: { cookie },
    });
    expect(before.json()).toMatchObject({
      available: true,
      domain: DOMAIN,
      address: null,
      senders: [],
      maxSizeMb: 1,
    });

    const on = await enable(h.t, cookie);
    expect(on.address).toMatch(
      new RegExp(`^notes\\+[a-z2-7]{26}@${DOMAIN.replaceAll('.', '\\.')}$`),
    );
    expect(on.senders).toEqual(['mixed.case@example.org']);
  });

  it('never leaks the secret through the settings document', async () => {
    const res = await h.t.app.inject({ method: 'GET', url: '/api/settings', headers: { cookie } });
    expect(res.body).not.toMatch(/notes\+|inbound/i);
  });

  it('replaces the sender list, normalizing and de-duplicating it', async () => {
    const res = await h.t.app.inject({
      method: 'PUT',
      url: '/api/email-to-note/senders',
      headers: { cookie },
      payload: { senders: ['Ana@Example.org', 'ana@example.org', 'bob@example.org'] },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as EmailToNote).senders).toEqual(['ana@example.org', 'bob@example.org']);
  });

  it('rejects an invalid address and a list over the limit', async () => {
    const bad = await h.t.app.inject({
      method: 'PUT',
      url: '/api/email-to-note/senders',
      headers: { cookie },
      payload: { senders: ['not-an-email'] },
    });
    expect(bad.statusCode).toBe(400);
    const many = await h.t.app.inject({
      method: 'PUT',
      url: '/api/email-to-note/senders',
      headers: { cookie },
      payload: { senders: Array.from({ length: 11 }, (_, i) => `s${i}@example.org`) },
    });
    expect(many.statusCode).toBe(400);
  });

  it('needs a session, and refuses personal access tokens', async () => {
    const anon = await h.t.app.inject({ method: 'GET', url: '/api/email-to-note' });
    expect(anon.statusCode).toBe(401);

    const created = await h.t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      headers: { cookie },
      payload: { name: 'script' },
    });
    const { token } = created.json() as { token: string };
    for (const [method, url] of [
      ['GET', '/api/email-to-note'],
      ['POST', '/api/email-to-note'],
      ['DELETE', '/api/email-to-note'],
    ] as const) {
      const res = await h.t.app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it('forgets idempotency records older than a month, and only those', async () => {
    const [account] = await h.t.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, 'mixed.case@example.org'));
    const userId = account?.id ?? '';
    expect(userId).not.toBe('');
    await h.t.db.insert(inboundMessages).values([
      { userId, messageHash: 'old', receivedAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) },
      { userId, messageHash: 'fresh' },
    ]);
    expect(await pruneInboundMessages(h.t.db, new Date())).toBe(1);
    const left = await h.t.db
      .select({ hash: inboundMessages.messageHash })
      .from(inboundMessages)
      .where(eq(inboundMessages.userId, userId));
    expect(left.map((r) => r.hash)).toEqual(['fresh']);
  });
});

describe('note by email — trusted relay verdict', () => {
  let h: Harness;
  let cookie: string;
  let address: string;
  const email = 'relay@example.org';

  beforeAll(async () => {
    h = await boot({ INBOUND_EMAIL_TRUSTED_RELAY: 'mx.relay.test' });
    cookie = await h.t.signUp(email, 'Relay');
    address = (await enable(h.t, cookie)).address ?? '';
  });
  afterAll(async () => {
    await shutdown(h);
  });

  const mail = (id: string, headers?: Record<string, string>): Mail => ({
    from: email,
    to: address,
    subject: `relay ${id}`,
    text: 'x',
    messageId: `<${id}@example.org>`,
    ...(headers ? { headers } : {}),
  });

  it('refuses mail the relay did not vouch for', async () => {
    const none = await sendExpectingRefusal(h.receiver.port, mail('none'));
    expect(none.responseCode).toBe(550);
    const failed = await sendExpectingRefusal(
      h.receiver.port,
      mail('fail', {
        'Authentication-Results': 'mx.relay.test; dmarc=fail header.from=example.org',
      }),
    );
    expect(failed.responseCode).toBe(550);
    // A verdict from some other authserv-id is just text the sender wrote.
    const forged = await sendExpectingRefusal(
      h.receiver.port,
      mail('forged', { 'Authentication-Results': 'evil.test; dmarc=pass header.from=example.org' }),
    );
    expect(forged.responseCode).toBe(550);
    expect(await listNotes(h.t, cookie)).toHaveLength(0);
  });

  it('accepts mail carrying dmarc=pass from the configured relay', async () => {
    await sendMail(
      h.receiver.port,
      mail('pass', {
        'Authentication-Results': 'mx.relay.test; spf=pass; dmarc=pass header.from=example.org',
      }),
    );
    expect((await listNotes(h.t, cookie)).map((n) => n.title)).toEqual(['relay pass']);
  });

  it('lets the relay own the topmost verdict: a pass forged lower down does not rescue a fail', async () => {
    const raw = [
      'Authentication-Results: mx.relay.test; dmarc=fail',
      'Authentication-Results: mx.relay.test; dmarc=pass',
      `From: ${email}`,
      `To: ${address}`,
      'Subject: stacked',
      'Message-ID: <stacked@example.org>',
      '',
      'x',
      '',
    ].join('\r\n');
    const transport = nodemailer.createTransport({
      host: '127.0.0.1',
      port: h.receiver.port,
      secure: false,
      ignoreTLS: true,
    });
    await expect(
      transport.sendMail({ envelope: { from: email, to: [address] }, raw }),
    ).rejects.toMatchObject({ responseCode: 550 });
    transport.close();
  });
});

describe('note by email — storage quota', () => {
  let h: Harness;
  let cookie: string;
  let address: string;
  const email = 'full@example.org';

  beforeAll(async () => {
    h = await boot({ USER_STORAGE_QUOTA_MB: '1', INBOUND_EMAIL_MAX_SIZE_MB: '5' });
    cookie = await h.t.signUp(email, 'Full');
    address = (await enable(h.t, cookie)).address ?? '';
  });
  afterAll(async () => {
    await shutdown(h);
  });

  it('bounces the whole message when its images would not fit, and keeps no note', async () => {
    const failure = await sendExpectingRefusal(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Too many photos',
      text: 'words that would have fit',
      messageId: '<quota-1@example.org>',
      attachments: [
        { filename: 'big.png', content: await noisePng(700), contentType: 'image/png' },
      ],
    });
    expect(failure.responseCode).toBe(552);
    expect(await listNotes(h.t, cookie)).toHaveLength(0);

    // The refusal did not burn the Message-ID: the sender can retry the same mail without the photos.
    await sendMail(h.receiver.port, {
      from: email,
      to: address,
      subject: 'Too many photos',
      text: 'words that would have fit',
      messageId: '<quota-1@example.org>',
    });
    expect(await listNotes(h.t, cookie)).toHaveLength(1);
  });
});

describe('note by email — HTTP adapter', () => {
  const SECRET = 's'.repeat(40);
  let h: Harness;
  let cookie: string;
  let address: string;
  const email = 'http@example.org';

  beforeAll(async () => {
    h = await boot({ INBOUND_EMAIL_HTTP_SECRET: SECRET });
    cookie = await h.t.signUp(email, 'Http');
    address = (await enable(h.t, cookie)).address ?? '';
  });
  afterAll(async () => {
    await shutdown(h);
  });

  const message = (subject: string, id: string, from = email, to = address) =>
    [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: ${subject}`,
      `Message-ID: <${id}@example.org>`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'posted by a relay',
      '',
    ].join('\r\n');

  const post = (
    body: string | Buffer,
    headers: Record<string, string> = {},
    { authorized = true }: { authorized?: boolean } = {},
  ) =>
    h.t.app.inject({
      method: 'POST',
      url: '/api/inbound/email',
      headers: {
        'content-type': 'message/rfc822',
        ...(authorized ? { authorization: `Bearer ${SECRET}` } : {}),
        'x-envelope-to': address,
        ...headers,
      },
      payload: body,
    });

  it('creates a note from a raw message and answers 201 with its id', async () => {
    const res = await post(message('Over HTTP', 'http-1'));
    expect(res.statusCode).toBe(201);
    const body = res.json() as InboundEmailResult;
    expect(body.status).toBe('created');
    const note = (await listNotes(h.t, cookie)).find((n) => n.id === body.noteIds[0]);
    expect(note?.title).toBe('Over HTTP');
    expect(note?.bodyHtml).toBe('<p>posted by a relay</p>');
  });

  it('answers 200 duplicate, and creates nothing, for a retried delivery', async () => {
    const first = await post(message('Retry me', 'http-2'));
    expect(first.statusCode).toBe(201);
    const again = await post(message('Retry me', 'http-2'));
    expect(again.statusCode).toBe(200);
    expect((again.json() as InboundEmailResult).status).toBe('duplicate');
    expect((await listNotes(h.t, cookie)).filter((n) => n.title === 'Retry me')).toHaveLength(1);
  });

  it('falls back to the To header when the relay passes no envelope', async () => {
    const res = await post(message('No envelope', 'http-3'), { 'x-envelope-to': '' });
    expect(res.statusCode).toBe(201);
  });

  it('wants the shared secret, before reading any body', async () => {
    expect((await post(message('x', 'a'), {}, { authorized: false })).statusCode).toBe(401);
    expect((await post(message('x', 'b'), { authorization: 'Bearer wrong' })).statusCode).toBe(401);
    expect((await post(message('x', 'c'), { authorization: `Bearer ${SECRET}x` })).statusCode).toBe(
      401,
    );
  });

  it('maps rejections to statuses a relay can act on', async () => {
    const stranger = await post(message('Spam', 'h-s', 'stranger@example.net'));
    expect(stranger.statusCode).toBe(403);

    const unknown = await post(message('Lost', 'h-u'), {
      'x-envelope-to': `notes+${'b'.repeat(26)}@${DOMAIN}`,
    });
    expect(unknown.statusCode).toBe(404);

    const empty = await post(
      [`From: ${email}`, `To: ${address}`, 'Message-ID: <h-e@example.org>', '', '', ''].join(
        '\r\n',
      ),
    );
    expect(empty.statusCode).toBe(422);

    const wrongType = await post(message('x', 'h-t'), { 'content-type': 'text/plain' });
    expect(wrongType.statusCode).toBe(415);
  });

  it('refuses a body over the size limit with 413', async () => {
    const big = `${message('Big', 'h-b')}${'x'.repeat(2 * MB)}`;
    expect((await post(big)).statusCode).toBe(413);
  });

  it('is invisible on an instance that has no secret configured', async () => {
    const off = await createTestApp({ INBOUND_EMAIL_DOMAIN: DOMAIN, INBOUND_SMTP_ENABLED: 'true' });
    try {
      const res = await off.app.inject({
        method: 'POST',
        url: '/api/inbound/email',
        headers: { 'content-type': 'message/rfc822', authorization: `Bearer ${SECRET}` },
        payload: message('x', 'off'),
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await off.close();
    }
  });
});

describe('note by email — receiver off', () => {
  let t: TestApp;
  let cookie: string;

  beforeAll(async () => {
    t = await createTestApp();
    cookie = await t.signUp('off@example.org', 'Off');
  });
  afterAll(async () => {
    await t.close();
  });

  it('reports itself unavailable and refuses to hand out an address', async () => {
    const get = await t.app.inject({
      method: 'GET',
      url: '/api/email-to-note',
      headers: { cookie },
    });
    expect(get.json()).toMatchObject({ available: false, domain: null, address: null });

    for (const [method, url, payload] of [
      ['POST', '/api/email-to-note', undefined],
      ['DELETE', '/api/email-to-note', undefined],
      ['PUT', '/api/email-to-note/senders', { senders: ['a@example.org'] }],
    ] as const) {
      const res = await t.app.inject({ method, url, headers: { cookie }, payload });
      expect(res.statusCode).toBe(409);
      expect((res.json() as { code: string }).code).toBe('email_to_note_unavailable');
    }
  });

  it('will not start an SMTP listener, and the HTTP adapter does not exist', async () => {
    await expect(
      startSmtpReceiver(
        {
          db: t.db,
          storage: t.storage,
          realtime: t.app.realtime,
          config: t.config,
          log: t.app.log,
        },
        { host: '127.0.0.1', port: 0 },
      ),
    ).rejects.toThrow(/not configured/);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/inbound/email',
      headers: { 'content-type': 'message/rfc822' },
      payload: 'From: a@b.c\r\n\r\nx',
    });
    expect(res.statusCode).toBe(404);
  });
});
