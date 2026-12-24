import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';
import { zAttachment } from './attachments.js';
import { zInviteRole, zNoteColor } from './common.js';
import { zNoteItem, zNoteType } from './notes.js';
import { zCollaborator } from './realtime.js';

/**
 * The owner's view of a note's public link. `url` null = no link; the address
 * itself is the credential, so revoking is deleting the row and creating again
 * mints a different one.
 */
export const zShareLink = z.object({
  url: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export type ShareLink = z.infer<typeof zShareLink>;

/** Days the link stays alive; null (the default) = until it is revoked. */
export const zCreateShareLink = z.object({
  expiresInDays: z.number().int().min(1).max(365).nullable().default(null),
});

/**
 * What a link holder gets: the note's SHARED content and nothing else. Every
 * per-user field (labels, reminder, pin, archive, board position) belongs to a
 * membership row and stays private, and no member's name or email travels —
 * the page is the note, not the account behind it. `color` is the owner's,
 * because they are the one publishing the paper.
 */
export const zPublicNote = z.object({
  type: zNoteType,
  title: z.string(),
  bodyHtml: z.string(),
  items: z.array(zNoteItem),
  attachments: z.array(zAttachment),
  color: zNoteColor,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type PublicNote = z.infer<typeof zPublicNote>;

/** An address a note can be shared with. */
export const zShareEmail = z.email().max(320);

/**
 * The owner re-shares an imported note with the people Keep had it shared with.
 * `emails` omitted = everyone still listed; naming some limits it to them. Each
 * one goes through the ordinary add-a-collaborator path, so the same rules
 * apply: a registered account, sharing switched on at both ends, the cap.
 */
export const zShareKeepSharees = z.object({
  emails: z.array(z.string().max(320)).min(1).max(LIMITS.collaboratorsPerNoteMax).optional(),
  /** Keep's collaborators could always edit, so that is the default here too. */
  role: zInviteRole.default('collaborator'),
});
export type ShareKeepSharees = z.infer<typeof zShareKeepSharees>;

export const zKeepShareeOutcome = z.enum([
  'shared',
  'already_shared',
  'no_account',
  'not_accepting',
  'sharing_disabled',
  'limit_reached',
  'failed',
]);
export type KeepShareeOutcome = z.infer<typeof zKeepShareeOutcome>;

export const zShareKeepShareesResult = z.object({
  results: z.array(
    z.object({
      email: z.string(),
      outcome: zKeepShareeOutcome,
      collaborator: zCollaborator.optional(),
    }),
  ),
});
export type ShareKeepShareesResult = z.infer<typeof zShareKeepShareesResult>;
