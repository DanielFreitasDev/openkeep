import { timingSafeEqual } from 'node:crypto';
import type { EmailToNote } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { eq, lt } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { inboundMessages } from '../../db/schema/inbound-email.js';
import { userSettings } from '../../db/schema/settings.js';
import { AppError, errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import type { Realtime } from '../../realtime/registry.js';
import { assertStorageQuota, uploadImage } from '../attachments/service.js';
import { createNote, getNote } from '../notes/service.js';
import { generateInboundToken, inboundAddress, parseRecipient } from './address.js';
import type { NoteDraft } from './message.js';
import { buildDraft, parseMessage, relayVouches } from './message.js';
import { InboundRejection } from './rejection.js';

// ------------------------------------------------------- account settings

/** How long a delivery is remembered. No mail queue retries for longer than this. */
const MESSAGE_MEMORY_DAYS = 30;

function unavailable(): AppError {
  return errors.conflict(
    'email_to_note_unavailable',
    'Creating notes by email is not set up',
    'The administrator of this instance has not turned on the email receiver.',
  );
}

/** Lowercase, trim, drop duplicates — the form every comparison below relies on. */
export function normalizeSenders(senders: string[]): string[] {
  return [...new Set(senders.map((s) => s.trim().toLowerCase()).filter((s) => s !== ''))];
}

async function readRow(db: Db, userId: string) {
  const [row] = await db
    .select({
      token: userSettings.inboundEmailToken,
      senders: userSettings.inboundEmailSenders,
    })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return row ?? { token: null, senders: [] as string[] };
}

function toDto(config: Config, row: { token: string | null; senders: string[] }): EmailToNote {
  const inbound = config.inbound;
  if (!inbound) {
    return { available: false, domain: null, address: null, senders: [], maxSizeMb: 0 };
  }
  return {
    available: true,
    domain: inbound.domain,
    address: row.token ? inboundAddress(row.token, inbound.domain) : null,
    senders: row.senders,
    maxSizeMb: Math.floor(inbound.maxSizeBytes / 1024 / 1024),
  };
}

export async function getEmailToNote(db: Db, config: Config, userId: string): Promise<EmailToNote> {
  if (!config.inbound) return toDto(config, { token: null, senders: [] });
  return toDto(config, await readRow(db, userId));
}

/**
 * Turns the address on, or — when it is already on — replaces it with a new
 * one, which retires the old address at once. The first time round the allowed
 * senders start as the account's own email: the safe default is "me, and only
 * me", and widening it is a deliberate act.
 */
export async function enableOrRotate(
  db: Db,
  config: Config,
  userId: string,
  accountEmail: string,
): Promise<EmailToNote> {
  if (!config.inbound) throw unavailable();
  const current = await readRow(db, userId);
  const token = generateInboundToken();
  const senders =
    current.token === null && current.senders.length === 0
      ? [accountEmail.trim().toLowerCase()]
      : current.senders;
  await db
    .insert(userSettings)
    .values({ userId, inboundEmailToken: token, inboundEmailSenders: senders })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { inboundEmailToken: token, inboundEmailSenders: senders },
    });
  return toDto(config, { token, senders });
}

/** Switches the address off. The sender list is kept, so turning it on again is one click. */
export async function disable(db: Db, config: Config, userId: string): Promise<EmailToNote> {
  if (!config.inbound) throw unavailable();
  await db
    .update(userSettings)
    .set({ inboundEmailToken: null })
    .where(eq(userSettings.userId, userId));
  return toDto(config, { token: null, senders: (await readRow(db, userId)).senders });
}

export async function setSenders(
  db: Db,
  config: Config,
  userId: string,
  senders: string[],
): Promise<EmailToNote> {
  if (!config.inbound) throw unavailable();
  const clean = normalizeSenders(senders);
  if (clean.length > LIMITS.inboundSendersPerUserMax) {
    throw errors.badRequest(`At most ${LIMITS.inboundSendersPerUserMax} sender addresses`);
  }
  await db
    .insert(userSettings)
    .values({ userId, inboundEmailSenders: clean })
    .onConflictDoUpdate({ target: userSettings.userId, set: { inboundEmailSenders: clean } });
  return toDto(config, { token: (await readRow(db, userId)).token, senders: clean });
}

/** Constant-time check of the relay's shared secret. */
export function secretMatches(given: string | undefined, expected: string): boolean {
  if (given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Drops idempotency records no retrying mail queue could still be holding. */
export async function pruneInboundMessages(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - MESSAGE_MEMORY_DAYS * 24 * 60 * 60 * 1000);
  const removed = await db
    .delete(inboundMessages)
    .where(lt(inboundMessages.receivedAt, cutoff))
    .returning({ id: inboundMessages.id });
  return removed.length;
}

// ---------------------------------------------------------------- routing

interface Account {
  userId: string;
  senders: string[];
}

async function accountForToken(db: Db, token: string): Promise<Account | null> {
  const [row] = await db
    .select({ userId: userSettings.userId, senders: userSettings.inboundEmailSenders })
    .from(userSettings)
    .where(eq(userSettings.inboundEmailToken, token))
    .limit(1);
  return row ?? null;
}

/**
 * RCPT-time check for the SMTP adapter: is this address one an account holds?
 * Returns the rejection to answer with, or null when mail may flow.
 */
export async function checkRecipient(
  db: Db,
  config: Config,
  address: string,
): Promise<InboundRejection | null> {
  if (!config.inbound) return new InboundRejection('disabled');
  const parsed = parseRecipient(address, config.inbound.domain);
  if (!parsed.ok) return new InboundRejection('unknown_recipient', parsed.reason);
  return (await accountForToken(db, parsed.token))
    ? null
    : new InboundRejection('unknown_recipient', 'token');
}

// -------------------------------------------------------------- ingestion

export interface InboundContext {
  db: Db;
  storage: Storage;
  realtime: Pick<Realtime, 'publishToUsers'>;
  config: Config;
  log: FastifyBaseLogger;
  /** Which adapter the bytes came through — logged, never acted on. */
  via: 'smtp' | 'http';
  remote?: string | undefined;
}

export type DeliveryResult =
  | { status: 'created'; userId: string; noteId: string }
  | { status: 'duplicate'; userId: string }
  | { status: 'rejected'; rejection: InboundRejection };

/**
 * The one door both adapters go through: raw RFC 822 bytes and the envelope
 * recipients (possibly none, for a relay that does not pass them on) in,
 * one result per account addressed out. Rejections are values, not throws, so
 * an adapter can answer a two-recipient message honestly; the only thing that
 * ever escapes is a bug.
 *
 * Nothing about the content is logged — not subject, not sender, not body —
 * only the reason, the adapter and the size.
 */
export async function ingestMessage(
  ctx: InboundContext,
  raw: Buffer,
  envelopeRecipients: string[],
): Promise<DeliveryResult[]> {
  const rejected = (rejection: InboundRejection, userId?: string): DeliveryResult[] => {
    ctx.log.warn(
      { via: ctx.via, reason: rejection.kind, bytes: raw.length, remote: ctx.remote, userId },
      'inbound email rejected',
    );
    return [{ status: 'rejected', rejection }];
  };

  const inbound = ctx.config.inbound;
  if (!inbound) return rejected(new InboundRejection('disabled'));
  if (raw.length > inbound.maxSizeBytes) return rejected(new InboundRejection('too_large'));

  let draft: NoteDraft;
  let relayOk: boolean;
  try {
    const parsed = await parseMessage(raw);
    draft = buildDraft(parsed, raw);
    relayOk =
      inbound.trustedRelay === null || relayVouches(parsed.headerLines, inbound.trustedRelay);
  } catch (err) {
    if (err instanceof InboundRejection) return rejected(err);
    ctx.log.error({ err, via: ctx.via }, 'inbound email could not be parsed');
    return rejected(new InboundRejection('unavailable'));
  }

  const candidates = envelopeRecipients.length > 0 ? envelopeRecipients : draft.headerRecipients;
  const tokens = new Set<string>();
  for (const candidate of candidates) {
    const parsed = parseRecipient(candidate, inbound.domain);
    if (parsed.ok) tokens.add(parsed.token);
  }

  const results: DeliveryResult[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    try {
      const account = await accountForToken(ctx.db, token);
      if (!account || seen.has(account.userId)) continue;
      seen.add(account.userId);
      results.push(await deliver(ctx, account, draft, relayOk, raw.length));
    } catch (err) {
      ctx.log.error({ err, via: ctx.via }, 'inbound email delivery failed');
      results.push({ status: 'rejected', rejection: new InboundRejection('unavailable') });
    }
  }
  if (results.length === 0) return rejected(new InboundRejection('unknown_recipient'));

  for (const r of results) {
    if (r.status === 'rejected') {
      ctx.log.warn(
        { via: ctx.via, reason: r.rejection.kind, bytes: raw.length, remote: ctx.remote },
        'inbound email rejected',
      );
    }
  }
  return results;
}

async function deliver(
  ctx: InboundContext,
  account: Account,
  draft: NoteDraft,
  relayOk: boolean,
  bytes: number,
): Promise<DeliveryResult> {
  const { db, config } = ctx;
  const reject = (kind: ConstructorParameters<typeof InboundRejection>[0]): DeliveryResult => ({
    status: 'rejected',
    rejection: new InboundRejection(kind),
  });

  // The From header is the sender's own claim; the allowed list is only as
  // strong as the transport behind it. Every From mailbox must be on the list.
  if (draft.from.length === 0 || !draft.from.every((f) => account.senders.includes(f))) {
    return reject('sender_not_allowed');
  }
  if (!relayOk) return reject('unauthenticated');
  if (draft.title === '' && draft.bodyText === '' && draft.images.length === 0) {
    return reject('empty');
  }

  // Judged before anything is written, so a full account bounces the whole
  // message instead of keeping the words and silently dropping the photos.
  try {
    await assertStorageQuota(
      db,
      { quotaBytes: config.storageQuotaBytes },
      account.userId,
      draft.images.reduce((sum, img) => sum + img.length, 0),
    );
  } catch (err) {
    if (err instanceof AppError && err.code === 'storage_quota_exceeded') {
      return reject('quota_exceeded');
    }
    throw err;
  }

  // Claim the Message-ID and create the note in ONE transaction: a retry that
  // arrives while the first delivery is still running waits on the unique
  // index and then sees the row; a crash in between leaves neither.
  const note = await db.transaction(async (tx) => {
    const [claim] = await tx
      .insert(inboundMessages)
      .values({ userId: account.userId, messageHash: draft.messageHash })
      .onConflictDoNothing()
      .returning({ id: inboundMessages.id });
    if (!claim) return null;
    const created = await createNote(tx as unknown as Db, account.userId, {
      type: 'text',
      title: draft.title,
      bodyHtml: draft.bodyHtml,
      items: [],
      pinned: false,
      color: 'default',
      background: 'none',
    });
    await tx
      .update(inboundMessages)
      .set({ noteId: created.id })
      .where(eq(inboundMessages.id, claim.id));
    return created;
  });
  if (!note) return { status: 'duplicate', userId: account.userId };

  // Images after the commit and one by one: a photo that will not decode
  // costs that photo, never the note the person wrote.
  let skipped = 0;
  for (const image of draft.images) {
    try {
      await uploadImage(db, ctx.storage, account.userId, note.id, image, {
        quotaBytes: config.storageQuotaBytes,
        touchNote: false,
      });
    } catch (err) {
      skipped += 1;
      ctx.log.warn({ err, via: ctx.via, userId: account.userId }, 'inbound email image skipped');
    }
  }

  const full = await getNote(db, account.userId, note.id);
  ctx.realtime.publishToUsers([account.userId], { type: 'note.added', payload: { note: full } });
  ctx.log.info(
    {
      via: ctx.via,
      userId: account.userId,
      noteId: note.id,
      bytes,
      images: draft.images.length - skipped,
      skippedImages: skipped,
    },
    'note created by email',
  );
  return { status: 'created', userId: account.userId, noteId: note.id };
}
