import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';

/**
 * This account's note-by-email address, as the Settings surface needs it.
 *
 * `available` is a property of the instance (the operator turned a receiver on
 * and named a domain), not of the account: when it is false the rest says
 * nothing and every mutation answers `email_to_note_unavailable`. `address` is
 * null while the account has not turned the address on. The secret is the
 * address itself, so this body is session-only and never part of user settings.
 */
export const zEmailToNote = z.object({
  available: z.boolean(),
  /** The domain addresses are issued under, or null when unavailable. */
  domain: z.string().nullable(),
  /** `notes+<token>@<domain>`, or null while the address is off. */
  address: z.string().nullable(),
  /** From addresses accepted on it (lowercase). */
  senders: z.array(z.string()),
  /** Largest message the receiver takes, in whole megabytes. */
  maxSizeMb: z.number().int().nonnegative(),
});
export type EmailToNote = z.infer<typeof zEmailToNote>;

/** The whole allowed-senders list, replaced on write like saved searches. */
export const zEmailToNoteSenders = z.object({
  senders: z.array(z.email().max(254)).max(LIMITS.inboundSendersPerUserMax),
});
export type EmailToNoteSenders = z.infer<typeof zEmailToNoteSenders>;

/** What the HTTP adapter answers once a message was handled. */
export const zInboundEmailResult = z.object({
  status: z.enum(['created', 'duplicate']),
  noteIds: z.array(z.uuid()),
});
export type InboundEmailResult = z.infer<typeof zInboundEmailResult>;
