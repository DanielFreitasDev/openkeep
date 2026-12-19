import nodemailer from 'nodemailer';
import type { Config } from '../config.js';

/** What the app needs from an outbound mail transport (nodemailer's, or a test double). */
type Transport = ReturnType<typeof nodemailer.createTransport>;
export type MailMessage = Parameters<Transport['sendMail']>[0];
export interface Mailer {
  sendMail(message: MailMessage): Promise<unknown>;
}

/**
 * The instance's outbound mail, or null when `SMTP_URL` is unset — then nothing
 * is ever sent. Every network wait has a ceiling: connecting (DNS, TCP, the
 * greeting, a STARTTLS upgrade) and each answer after that. nodemailer's own
 * defaults are two and ten minutes, long enough for a stuck relay to hold a
 * password-reset request or a mail job far past anyone's patience.
 */
export function createMailer(config: Config): Mailer | null {
  if (!config.SMTP_URL) return null;
  const connectMs = config.SMTP_CONNECT_TIMEOUT_SECONDS * 1000;
  return nodemailer.createTransport({
    url: config.SMTP_URL,
    connectionTimeout: connectMs,
    greetingTimeout: connectMs,
    dnsTimeout: connectMs,
    socketTimeout: config.SMTP_TIMEOUT_SECONDS * 1000,
  });
}

/** The bare address of `SMTP_FROM` ("OpenKeep <keep@example.com>" → "keep@example.com"). */
export function fromAddress(config: Config): string {
  const from = config.SMTP_FROM?.trim();
  if (!from) return 'openkeep@localhost';
  const angled = from.match(/<([^<>\s]+@[^<>\s]+)>/);
  return angled?.[1] ?? from;
}
