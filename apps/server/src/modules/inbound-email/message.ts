import { createHash } from 'node:crypto';
import { LIMITS, plainTextToHtml } from '@openkeep/shared';
import type { HeaderLines, ParsedMail } from 'mailparser';
import { simpleParser } from 'mailparser';
import { htmlToPlainText, sanitizeNoteHtml } from '../../lib/sanitize.js';
import { InboundRejection } from './rejection.js';

/** Image types the note pipeline accepts; anything else attached is left out. */
const IMAGE_TYPE_RE = /^image\/(jpeg|png|gif|webp)$/i;

export interface NoteDraft {
  title: string;
  /** Already within the note limits, so creating the note cannot fail on size. */
  bodyHtml: string;
  /** Plain text of the body — what decides whether the message has any content. */
  bodyText: string;
  images: Buffer[];
  /** Lowercase addresses of every From mailbox. */
  from: string[];
  /** Recipient-looking addresses in the headers, for relays that give no envelope. */
  headerRecipients: string[];
  /** Idempotency key: sha256 of the Message-ID, or of the bytes when there is none. */
  messageHash: string;
}

/**
 * MIME is parsed by mailparser (the Nodemailer project's parser). It is
 * deliberately lenient — it recovers from almost anything — so a throw here
 * means the input is not a message at all. The cid: rewrite is switched off:
 * it would inline every embedded image as a data: URL, megabytes of text the
 * sanitizer is about to throw away.
 */
export async function parseMessage(raw: Buffer): Promise<ParsedMail> {
  try {
    return await simpleParser(raw, {
      skipHtmlToText: true,
      skipTextToHtml: true,
      skipTextLinks: true,
      keepCidLinks: true,
      checksumAlgo: false,
    });
  } catch {
    throw new InboundRejection('malformed');
  }
}

// ---------------------------------------------------------------- text

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

function normalizeTitle(subject: string | undefined): string {
  return (subject ?? '')
    .replace(/\s+/g, ' ')
    .replace(CONTROL_RE, '')
    .trim()
    .slice(0, LIMITS.noteTitleMax);
}

/**
 * Plain text as a note body. The one trimming rule is the signature
 * separator of RFC 3676 §4.3 — a line of exactly `-- ` — because it is the
 * only convention mail clients agree on. Quoted replies are kept: guessing
 * where a quote ends loses words, and a forwarded note IS a quote.
 */
function cleanPlainText(text: string): string {
  let t = text.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '');
  const signature = t.search(/(?:^|\n)-- (?:\n|$)/);
  if (signature !== -1) t = t.slice(0, signature);
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

/** Shrinks plain text until both the text and the HTML it renders to fit a note. */
function fitPlainText(text: string): { bodyText: string; bodyHtml: string } {
  let bodyText = text.slice(0, LIMITS.noteBodyTextMax);
  let bodyHtml = plainTextToHtml(bodyText);
  while (bodyHtml.length > LIMITS.noteBodyHtmlMax) {
    bodyText = bodyText.slice(0, Math.floor(bodyText.length * 0.9));
    bodyHtml = plainTextToHtml(bodyText);
  }
  return { bodyText, bodyHtml };
}

/**
 * HTML mail is a layout, not a document: the sanitizer keeps the note
 * vocabulary and drops everything else, but it also drops the `<div>` and
 * `<tr>` boundaries that were the only thing separating the lines. Marking
 * them with a break first keeps "Hello</div><div>World" from collapsing into
 * "HelloWorld".
 */
function sanitizeMailHtml(html: string): string {
  const prepared = html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(div|tr|table|section|article|header|footer)\s*>/gi, '</$1><br>')
    .replace(/<\/td\s*>/gi, '</td> ');
  return sanitizeNoteHtml(prepared)
    .replace(/(?:<br\s*\/?>\s*){3,}/gi, '<br><br>')
    .replace(/^(?:\s*<br\s*\/?>)+|(?:<br\s*\/?>\s*)+$/gi, '')
    .trim();
}

function bodyOf(parsed: ParsedMail): { bodyText: string; bodyHtml: string } {
  // text/plain wins when both exist: it is what the sender typed, with none of
  // the markup a mail client wraps around it.
  const plain = cleanPlainText(parsed.text ?? '');
  if (plain !== '') return fitPlainText(plain);

  if (typeof parsed.html === 'string' && parsed.html.trim() !== '') {
    const sanitized = sanitizeMailHtml(parsed.html);
    const text = htmlToPlainText(sanitized).trim();
    if (text === '') return { bodyText: '', bodyHtml: '' };
    if (text.length <= LIMITS.noteBodyTextMax && sanitized.length <= LIMITS.noteBodyHtmlMax) {
      return { bodyText: text, bodyHtml: sanitized };
    }
    // Too long to keep its formatting: keep the words instead of refusing the mail.
    return fitPlainText(text);
  }
  return { bodyText: '', bodyHtml: '' };
}

// ------------------------------------------------------------ addresses

function fromAddresses(parsed: ParsedMail): string[] {
  const out: string[] = [];
  const walk = (entries: { address?: string; group?: unknown[] }[]) => {
    for (const e of entries) {
      if (e.address) out.push(e.address.trim().toLowerCase());
      if (Array.isArray(e.group)) walk(e.group as { address?: string }[]);
    }
  };
  walk(parsed.from?.value ?? []);
  return out;
}

const RECIPIENT_HEADERS = new Set([
  'delivered-to',
  'x-original-to',
  'x-envelope-to',
  'envelope-to',
  'to',
  'cc',
]);

function recipientsFromHeaders(lines: HeaderLines): string[] {
  const found: string[] = [];
  for (const { key, line } of lines) {
    if (!RECIPIENT_HEADERS.has(key.toLowerCase())) continue;
    for (const m of line.matchAll(/[^\s<>,;"()]+@[^\s<>,;"()]+/g)) found.push(m[0]);
  }
  return found;
}

/**
 * Did the trusted relay vouch for the sender? Only the topmost
 * `Authentication-Results` header stamped with the configured authserv-id
 * counts — a relay prepends its own, so anything lower came from further
 * upstream (or from the sender) — and only `dmarc=pass` does, since SPF or
 * DKIM passing for some unrelated domain says nothing about the From address.
 */
export function relayVouches(lines: HeaderLines, authservId: string): boolean {
  const wanted = authservId.trim().toLowerCase();
  for (const { key, line } of lines) {
    if (key.toLowerCase() !== 'authentication-results') continue;
    const value = line
      .slice(line.indexOf(':') + 1)
      .replace(/\r?\n[ \t]+/g, ' ')
      .trim();
    const [idPart = '', ...results] = value.split(';');
    if ((idPart.trim().split(/\s+/)[0] ?? '').toLowerCase() !== wanted) continue;
    return results.some((r) => /^\s*dmarc\s*=\s*pass\b/i.test(r));
  }
  return false;
}

// ---------------------------------------------------------------- draft

export function buildDraft(parsed: ParsedMail, raw: Buffer): NoteDraft {
  const { bodyText, bodyHtml } = bodyOf(parsed);
  const images = parsed.attachments
    // `related` parts are the HTML's own furniture — logos, tracking pixels,
    // signature banners — not something the sender meant to send.
    .filter((a) => IMAGE_TYPE_RE.test(a.contentType) && a.related !== true && a.content.length > 0)
    .slice(0, LIMITS.attachmentsPerNoteMax)
    .map((a) => a.content);

  const messageId = parsed.messageId?.trim();
  const hash = createHash('sha256');
  if (messageId) hash.update(`id:${messageId}`);
  else hash.update('raw:').update(raw);

  return {
    title: normalizeTitle(parsed.subject),
    bodyHtml,
    bodyText,
    images,
    from: fromAddresses(parsed),
    headerRecipients: recipientsFromHeaders(parsed.headerLines),
    messageHash: hash.digest('hex'),
  };
}
