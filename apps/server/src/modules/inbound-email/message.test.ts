import { LIMITS } from '@openkeep/shared';
import { describe, expect, it } from 'vitest';
import { buildDraft, parseMessage, relayVouches } from './message.js';

const raw = (headers: string[], body: string) =>
  Buffer.from([...headers, '', body].join('\r\n'), 'utf8');

const draftOf = async (headers: string[], body: string) => {
  const bytes = raw(headers, body);
  return buildDraft(await parseMessage(bytes), bytes);
};

const PLAIN = ['From: Ana <Ana@Example.org>', 'Content-Type: text/plain; charset=utf-8'];

describe('buildDraft', () => {
  it('decodes an encoded subject and flattens it onto one line', async () => {
    const d = await draftOf(
      ['From: a@example.org', 'Subject: =?UTF-8?B?Q2Fmw6kgIG1lbnU=?=\r\n  second line'],
      'x',
    );
    expect(d.title).toBe('Café menu second line');
  });

  it('caps the title at the note limit', async () => {
    const d = await draftOf([...PLAIN, `Subject: ${'t'.repeat(LIMITS.noteTitleMax + 50)}`], 'x');
    expect(d.title).toHaveLength(LIMITS.noteTitleMax);
  });

  it('lowercases From, keeps every mailbox of a multi-sender header', async () => {
    const d = await draftOf(['From: Ana <Ana@Example.org>, bob@Example.NET', 'Subject: s'], 'x');
    expect(d.from).toEqual(['ana@example.org', 'bob@example.net']);
  });

  it('reports no sender when From is missing', async () => {
    const d = await draftOf(['Subject: s'], 'x');
    expect(d.from).toEqual([]);
  });

  it('cuts at the RFC 3676 signature line and nowhere else', async () => {
    const d = await draftOf(
      [...PLAIN, 'Subject: s'],
      'keep this\r\n--\r\nnot a signature, a dash line\r\nmore\r\n-- \r\nAna\r\nbye',
    );
    expect(d.bodyText).toBe('keep this\n--\nnot a signature, a dash line\nmore');
  });

  it('collapses runs of blank lines and strips control characters', async () => {
    const d = await draftOf([...PLAIN, 'Subject: s'], 'a\r\n\r\n\r\n\r\n\u0007b\u0000');
    expect(d.bodyText).toBe('a\n\nb');
    expect(d.bodyHtml).toBe('<p>a</p><p></p><p>b</p>');
  });

  it('truncates a body past the note limit instead of refusing the mail', async () => {
    const d = await draftOf([...PLAIN, 'Subject: s'], 'w'.repeat(LIMITS.noteBodyTextMax + 500));
    expect(d.bodyText).toHaveLength(LIMITS.noteBodyTextMax);
    expect(d.bodyHtml.length).toBeLessThanOrEqual(LIMITS.noteBodyHtmlMax);
  });

  it('shrinks text whose escaped HTML would overflow the HTML limit', async () => {
    // "&" becomes "&amp;" — five times the bytes for the same character.
    const d = await draftOf([...PLAIN, 'Subject: s'], '&'.repeat(LIMITS.noteBodyTextMax));
    expect(d.bodyHtml.length).toBeLessThanOrEqual(LIMITS.noteBodyHtmlMax);
    expect(d.bodyText.length).toBeGreaterThan(0);
  });

  it('falls back to flattened text when sanitized HTML is too long to keep', async () => {
    const html = `<p>${'<b>w</b> '.repeat(15_000)}</p>`;
    const d = await draftOf(
      ['From: a@example.org', 'Subject: s', 'Content-Type: text/html; charset=utf-8'],
      html,
    );
    expect(d.bodyText.length).toBeLessThanOrEqual(LIMITS.noteBodyTextMax);
    expect(d.bodyHtml.length).toBeLessThanOrEqual(LIMITS.noteBodyHtmlMax);
    expect(d.bodyHtml).not.toContain('<strong>');
  });

  it('treats whitespace-only HTML as empty', async () => {
    const d = await draftOf(
      ['From: a@example.org', 'Content-Type: text/html; charset=utf-8'],
      '<html><body><div> <br> </div></body></html>',
    );
    expect(d.bodyText).toBe('');
    expect(d.title).toBe('');
  });

  it('keys on the Message-ID, and on the bytes when there is none', async () => {
    const a = await draftOf([...PLAIN, 'Message-ID: <one@x>'], 'a');
    const sameId = await draftOf([...PLAIN, 'Message-ID: <one@x>', 'Subject: edited'], 'different');
    const other = await draftOf([...PLAIN, 'Message-ID: <two@x>'], 'a');
    expect(sameId.messageHash).toBe(a.messageHash);
    expect(other.messageHash).not.toBe(a.messageHash);

    const noIdA = await draftOf(PLAIN, 'a');
    const noIdB = await draftOf(PLAIN, 'b');
    expect(noIdA.messageHash).toBe((await draftOf(PLAIN, 'a')).messageHash);
    expect(noIdA.messageHash).not.toBe(noIdB.messageHash);
    expect(noIdA.messageHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('reads recipient addresses out of the routing headers', async () => {
    const d = await draftOf(
      [
        'From: a@example.org',
        'Delivered-To: notes+aaaaaaaaaaaaaaaaaaaaaaaaaa@notes.example.test',
        'To: Someone <someone@example.net>, "Notes" <notes+bbbbbbbbbbbbbbbbbbbbbbbbbb@notes.example.test>',
        'Subject: s',
      ],
      'x',
    );
    expect(d.headerRecipients).toEqual([
      'notes+aaaaaaaaaaaaaaaaaaaaaaaaaa@notes.example.test',
      'someone@example.net',
      'notes+bbbbbbbbbbbbbbbbbbbbbbbbbb@notes.example.test',
    ]);
  });

  it('takes images that are attachments, in order, and ignores the rest', async () => {
    const boundary = 'b1';
    const png = Buffer.from('iVBORw0KGgo=', 'base64').toString('base64');
    const body = [
      `--${boundary}`,
      'Content-Type: text/plain',
      '',
      'hi',
      `--${boundary}`,
      'Content-Type: image/png; name=a.png',
      'Content-Disposition: attachment; filename=a.png',
      'Content-Transfer-Encoding: base64',
      '',
      png,
      `--${boundary}`,
      'Content-Type: application/pdf; name=a.pdf',
      'Content-Disposition: attachment; filename=a.pdf',
      'Content-Transfer-Encoding: base64',
      '',
      png,
      `--${boundary}--`,
      '',
    ].join('\r\n');
    const d = await draftOf(
      ['From: a@example.org', `Content-Type: multipart/mixed; boundary=${boundary}`],
      body,
    );
    expect(d.images).toHaveLength(1);
  });
});

describe('relayVouches', () => {
  const lines = (...values: string[]) =>
    values.map((line) => ({ key: line.split(':')[0] ?? '', line }));

  it('wants dmarc=pass from the configured authserv-id', () => {
    expect(
      relayVouches(
        lines('Authentication-Results: mx.relay.test; dmarc=pass header.from=a.b'),
        'mx.relay.test',
      ),
    ).toBe(true);
    expect(
      relayVouches(
        lines('Authentication-Results: mx.relay.test; spf=pass; dkim=pass'),
        'mx.relay.test',
      ),
    ).toBe(false);
    expect(
      relayVouches(lines('Authentication-Results: mx.relay.test; dmarc=fail'), 'mx.relay.test'),
    ).toBe(false);
  });

  it('ignores verdicts stamped by anyone else, and matches the id case-insensitively', () => {
    expect(
      relayVouches(lines('Authentication-Results: other.test; dmarc=pass'), 'mx.relay.test'),
    ).toBe(false);
    expect(
      relayVouches(lines('Authentication-Results: MX.Relay.TEST 1; dmarc=pass'), 'mx.relay.test'),
    ).toBe(true);
    expect(relayVouches(lines('X-Other: mx.relay.test; dmarc=pass'), 'mx.relay.test')).toBe(false);
  });

  it('lets the topmost matching header decide', () => {
    expect(
      relayVouches(
        lines(
          'Authentication-Results: mx.relay.test; dmarc=fail',
          'Authentication-Results: mx.relay.test; dmarc=pass',
        ),
        'mx.relay.test',
      ),
    ).toBe(false);
  });

  it('reads a folded header', () => {
    expect(
      relayVouches(
        lines(
          'Authentication-Results: mx.relay.test;\r\n spf=pass;\r\n dmarc=pass header.from=a.b',
        ),
        'mx.relay.test',
      ),
    ).toBe(true);
  });
});
