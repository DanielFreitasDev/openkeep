import { z } from 'zod';
import { zId } from './common.js';

/**
 * The Google scopes OpenKeep asks for, each only when the feature that needs
 * it is first used (incremental authorization). Both are the narrowest scope
 * that does the job: `drive.file` reaches only the files OpenKeep itself
 * creates, never the rest of the person's Drive.
 */
export const GOOGLE_SCOPES = {
  /** Create the Google Doc behind "Copy to Google Docs". */
  docs: 'https://www.googleapis.com/auth/drive.file',
  /** Keep reminders as tasks in the default Google Tasks list. */
  tasks: 'https://www.googleapis.com/auth/tasks',
} as const;

export const zGoogleFeature = z.enum(['docs', 'tasks']);
export type GoogleFeature = z.infer<typeof zGoogleFeature>;

/**
 * This account's Google connection, as the integrations need it.
 *
 * - `available` — the instance has a Google client configured; when false
 *   nothing Google-related is offered anywhere.
 * - `status` — `connected` while OpenKeep holds a usable grant for at least
 *   one integration scope; `reconnect` when Google stopped honouring it
 *   (revoked or expired) and the person has to grant it again;
 *   `disconnected` otherwise.
 * - `docs` / `tasks` — whether that integration's scope is granted and usable.
 * - `tasksSync` — the person's switch for keeping reminders in Google Tasks.
 */
export const zGoogleIntegration = z.object({
  available: z.boolean(),
  status: z.enum(['disconnected', 'connected', 'reconnect']),
  docs: z.boolean(),
  tasks: z.boolean(),
  tasksSync: z.boolean(),
});
export type GoogleIntegration = z.infer<typeof zGoogleIntegration>;

export const zGoogleTasksSync = z.object({ enabled: z.boolean() });
export type GoogleTasksSync = z.infer<typeof zGoogleTasksSync>;

/** Copying more than the one note, and what to call a Doc that has no title to go by. */
export const zCopyToGoogleDocs = z.object({
  noteIds: z
    .array(zId)
    .max(49)
    .optional()
    .describe('Notes that follow the first one in the same Doc, in this order.'),
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe('The name of a Doc made of several notes, or of one without a title.'),
});
export type CopyToGoogleDocs = z.infer<typeof zCopyToGoogleDocs>;

/** The Google Doc notes were copied into. */
export const zGoogleDocCopy = z.object({
  documentId: z.string(),
  url: z.url(),
});
export type GoogleDocCopy = z.infer<typeof zGoogleDocCopy>;
