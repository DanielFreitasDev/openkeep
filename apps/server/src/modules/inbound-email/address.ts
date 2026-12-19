import { randomInt } from 'node:crypto';

/**
 * The address an account receives notes at is `notes+<token>@<domain>`.
 *
 * The token is lowercase base32 on purpose. The local part of an address is
 * case-sensitive on paper and lowercased by half the mail systems on the way
 * in, so a mixed-case secret (like the calendar feed's base64url) would stop
 * matching after one hop. 26 characters × 5 bits is 130 bits of entropy.
 *
 * The fixed `notes+` prefix is not decoration: it lets an operator route
 * exactly `notes+*@domain` to OpenKeep from a relay (Postfix, Cloudflare
 * Email Routing, a provider's inbound rule) instead of a catch-all, and it
 * means a stray address is rejected before any lookup happens.
 */
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const TOKEN_LENGTH = 26;
const LOCAL_PREFIX = 'notes+';
const TOKEN_RE = /^[a-z2-7]{26}$/;

export function generateInboundToken(): string {
  let token = '';
  // randomInt is uniform; indexing a 32-letter alphabet with a masked byte would be too,
  // but this stays correct if the alphabet is ever changed.
  for (let i = 0; i < TOKEN_LENGTH; i++) token += ALPHABET[randomInt(ALPHABET.length)];
  return token;
}

export function inboundAddress(token: string, domain: string): string {
  return `${LOCAL_PREFIX}${token}@${domain}`;
}

export type RecipientParse =
  | { ok: true; token: string }
  | { ok: false; reason: 'domain' | 'format' };

/**
 * Picks the token out of an envelope recipient. `domain` is already lowercase
 * (the config lowercases it). Angle brackets and a trailing dot on the domain
 * are tolerated because relays hand them over inconsistently.
 */
export function parseRecipient(raw: string, domain: string): RecipientParse {
  const address = raw.trim().replace(/^<|>$/g, '').toLowerCase();
  const at = address.lastIndexOf('@');
  if (at < 1) return { ok: false, reason: 'format' };
  const host = address.slice(at + 1).replace(/\.$/, '');
  if (host !== domain) return { ok: false, reason: 'domain' };
  const local = address.slice(0, at);
  if (!local.startsWith(LOCAL_PREFIX)) return { ok: false, reason: 'format' };
  const token = local.slice(LOCAL_PREFIX.length);
  return TOKEN_RE.test(token) ? { ok: true, token } : { ok: false, reason: 'format' };
}
