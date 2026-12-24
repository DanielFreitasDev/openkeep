import { type ConvertRefusal, type ErrorCode, LIMITS } from '@openkeep/shared';

/**
 * Application error carrying an RFC 9457 problem-details payload.
 * Thrown from services; translated by the global error handler.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly title: string;
  readonly detail: string | undefined;
  readonly fieldErrors: { path: string; message: string }[] | undefined;
  /** Sent as `Retry-After` (seconds) by the error handler. */
  retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    code: ErrorCode,
    title: string,
    detail?: string,
    fieldErrors?: { path: string; message: string }[],
  ) {
    super(detail ?? title);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = detail;
    this.fieldErrors = fieldErrors;
  }
}

const CANNOT_CONVERT: Record<ConvertRefusal, [title: string, detail: string]> = {
  convert_too_many_lines: [
    'Too many lines for a list',
    `A list holds up to ${LIMITS.itemsPerNoteMax} items.`,
  ],
  convert_line_too_long: [
    'A line is too long for a list item',
    `A list item holds up to ${LIMITS.itemTextMax} characters.`,
  ],
  convert_list_too_long: [
    'The list is too long for a text note',
    `The text of a note holds up to ${LIMITS.noteBodyTextMax} characters.`,
  ],
};

export const errors = {
  badRequest: (detail?: string) => new AppError(400, 'bad_request', 'Bad Request', detail),
  unauthorized: (detail?: string) => new AppError(401, 'unauthorized', 'Unauthorized', detail),
  forbidden: (detail?: string) => new AppError(403, 'forbidden', 'Forbidden', detail),
  /** Non-members receive the same 404 as a missing note — no existence oracle. */
  notFound: (detail?: string) => new AppError(404, 'not_found', 'Not Found', detail),
  conflict: (code: ErrorCode, title: string, detail?: string) =>
    new AppError(409, code, title, detail),
  /** An attachment's file is missing from storage, so an operation that must copy it cannot. */
  attachmentUnavailable: () =>
    new AppError(
      409,
      'attachment_unavailable',
      'Attachment unavailable',
      'An attachment could not be copied, so nothing was changed.',
    ),
  /** 429 with `Retry-After`, the same answer the per-IP rate limiter gives. */
  tooManyAttempts: (retryAfterSeconds: number, detail: string) => {
    const err = new AppError(429, 'rate_limited', 'Too many attempts', detail);
    err.retryAfterSeconds = retryAfterSeconds;
    return err;
  },
  noteTrashed: () =>
    new AppError(409, 'note_trashed', 'Note is in the trash', 'Restore the note to edit it.'),
  /**
   * The note is protected and this session has not re-authenticated. 423 is
   * the literal answer ("Locked"), and the client turns it into the unlock
   * prompt rather than an error toast.
   */
  noteLocked: () =>
    new AppError(
      423,
      'note_locked',
      'Note is protected',
      'Confirm your password or PIN to open this note.',
    ),
  /** Wrong password/PIN — never says which one was wrong, or whether one exists. */
  invalidCredential: (detail: string) =>
    new AppError(401, 'invalid_credential', 'Incorrect credentials', detail),
  /** Shared with view-only permission — distinct from a plain 403 so clients can say so. */
  readOnlyNote: () =>
    new AppError(
      403,
      'note_read_only',
      'View-only access',
      'This note is shared with you for viewing only.',
    ),
  labelLimitReached: () =>
    new AppError(
      400,
      'label_limit_reached',
      'Label limit reached',
      `You can create up to ${LIMITS.labelsPerUserMax} labels.`,
    ),
  /** Reparenting a label under itself or under one of its own descendants. */
  labelCycle: () =>
    new AppError(
      400,
      'label_cycle',
      'Invalid parent label',
      'A label cannot be nested inside itself.',
    ),
  cannotConvert: (reason: ConvertRefusal) => new AppError(409, reason, ...CANNOT_CONVERT[reason]),
  tokenLimitReached: () =>
    new AppError(
      400,
      'token_limit_reached',
      'API token limit reached',
      'You can create up to 10 API tokens.',
    ),
  payloadTooLarge: (detail?: string) =>
    new AppError(413, 'payload_too_large', 'Payload Too Large', detail),
  /**
   * The account's storage allowance, not this request's byte cap — a distinct
   * code because the answer is "delete something", never "send a smaller file".
   */
  storageQuotaExceeded: (detail: string) =>
    new AppError(413, 'storage_quota_exceeded', 'Storage quota reached', detail),
  unsupportedMediaType: (detail?: string) =>
    new AppError(415, 'unsupported_media_type', 'Unsupported Media Type', detail),
  /** A `Range` that starts past the end of the file. */
  rangeNotSatisfiable: (size: number) =>
    new AppError(416, 'bad_request', 'Range Not Satisfiable', `The file has ${size} bytes.`),
  internal: (detail?: string) =>
    new AppError(500, 'internal_error', 'Internal Server Error', detail),
};
