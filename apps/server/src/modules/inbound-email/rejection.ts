/**
 * Why a message was not turned into a note. One vocabulary for both adapters:
 * the SMTP listener maps it to a reply code, the HTTP endpoint to a status, so
 * a relay retries exactly the failures that can heal on their own (`unavailable`)
 * and bounces the rest.
 */
export type RejectionKind =
  | 'disabled'
  | 'unknown_recipient'
  | 'sender_not_allowed'
  | 'unauthenticated'
  | 'too_large'
  | 'empty'
  | 'malformed'
  | 'quota_exceeded'
  | 'unavailable';

export class InboundRejection extends Error {
  readonly kind: RejectionKind;

  constructor(kind: RejectionKind, detail?: string) {
    super(detail ?? kind);
    this.name = 'InboundRejection';
    this.kind = kind;
  }
}

/** What the sender's mail server is told, in plain words (no enhanced status codes). */
export const SMTP_REPLY: Record<RejectionKind, { code: number; message: string }> = {
  disabled: { code: 550, message: 'Creating notes by email is switched off here' },
  unknown_recipient: { code: 550, message: 'No such mailbox' },
  sender_not_allowed: { code: 550, message: 'Sender is not allowed to write to this mailbox' },
  unauthenticated: { code: 550, message: 'Sender could not be authenticated' },
  too_large: { code: 552, message: 'Message exceeds the maximum message size' },
  empty: { code: 554, message: 'Message has no subject, text or image to keep' },
  malformed: { code: 554, message: 'Message could not be parsed' },
  quota_exceeded: { code: 552, message: 'Storage allowance of this mailbox is full' },
  unavailable: { code: 451, message: 'Temporary local problem, try again later' },
};

/** The HTTP status of the same decision, for the relay-facing endpoint. */
export const HTTP_STATUS: Record<RejectionKind, number> = {
  disabled: 404,
  unknown_recipient: 404,
  sender_not_allowed: 403,
  unauthenticated: 403,
  too_large: 413,
  empty: 422,
  malformed: 400,
  quota_exceeded: 413,
  unavailable: 503,
};
