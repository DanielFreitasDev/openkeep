import { z } from 'zod';
import { NOTE_BACKGROUNDS } from '../constants/backgrounds.js';
import { NOTE_COLORS } from '../constants/colors.js';

export const zId = z.uuid();

export const zNoteColor = z.enum(NOTE_COLORS);
export const zNoteBackground = z.enum(NOTE_BACKGROUNDS);

/**
 * Membership level. `collaborator` IS the editor level — the name predates
 * read-only sharing and stays, so no stored row and no client DTO has to be
 * rewritten to gain a third level. Ordered least → most authority.
 */
export const zNoteRole = z.enum(['viewer', 'collaborator', 'owner']);
export type NoteRole = z.infer<typeof zNoteRole>;

/** The two levels the owner can hand out. */
export const zInviteRole = z.enum(['collaborator', 'viewer']);
export type InviteRole = z.infer<typeof zInviteRole>;

/** RFC 9457 problem details, extended with our stable machine-readable `code`. */
export const zProblemDetails = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string().optional(),
  requestId: z.string().optional(),
  /** Field-level validation issues, when applicable. */
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

export type ProblemDetails = z.infer<typeof zProblemDetails>;

/** Stable error code catalog (§ API error model). */
export const ERROR_CODES = [
  'bad_request',
  'validation_failed',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'note_trashed',
  'note_locked',
  'invalid_credential',
  'label_limit_reached',
  'label_exists',
  'label_cycle',
  'item_limit_reached',
  'convert_too_many_lines',
  'convert_line_too_long',
  'convert_list_too_long',
  'attachment_limit_reached',
  'collaborator_limit_reached',
  'token_limit_reached',
  'webhook_limit_reached',
  'email_to_note_unavailable',
  'google_not_connected',
  'google_unavailable',
  'sharing_disabled',
  'sharing_disabled_for_target',
  'collaborator_not_registered',
  'already_collaborator',
  'note_read_only',
  'payload_too_large',
  'storage_quota_exceeded',
  'attachment_unavailable',
  'unsupported_media_type',
  'media_text_unavailable',
  'media_text_failed',
  'rate_limited',
  'ai_not_configured',
  'ai_not_enabled',
  'ai_unavailable',
  'ai_timeout',
  'internal_error',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
