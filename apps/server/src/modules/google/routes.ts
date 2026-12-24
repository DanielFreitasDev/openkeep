import {
  zCopyToGoogleDocs,
  zGoogleDocCopy,
  zGoogleIntegration,
  zGoogleTasksSync,
  zId,
} from '@openkeep/shared';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import type { Storage } from '../../lib/storage.js';
import { rejectPatAuth } from '../../plugins/auth.js';
import { disconnectGoogle, getGoogleIntegration, setGoogleTasksSync } from './connection.js';
import { copyNotesToGoogleDocs } from './docs.js';
import type { EnqueueGoogleTasksSync } from './tasks.js';
import { reminderNoteIds } from './tasks.js';

/**
 * Google integrations: "Copy to Google Docs" and reminders kept in Google
 * Tasks. Connecting is Better Auth's `linkSocial` (POST /api/auth/link-social
 * with the extra scope), so there is no connect route here. Every route is
 * session-only: a personal access token must not be able to send notes to a
 * third party or rewire the person's Google grant.
 */
export function registerGoogleRoutes(
  app: App,
  db: Db,
  config: Config,
  storage: Storage,
  enqueueTasksSync: EnqueueGoogleTasksSync,
): void {
  const auth = { preHandler: [app.requireAuth, rejectPatAuth] };
  const deps = { db, config };

  app.get(
    '/api/integrations/google',
    {
      ...auth,
      schema: {
        tags: ['integrations'],
        description:
          "This account's Google connection: whether the instance offers it, whether a grant is held (or must be renewed), which integrations it covers, and the Tasks sync switch.",
        response: { 200: zGoogleIntegration },
      },
    },
    async (req) => getGoogleIntegration(deps, req.user.id),
  );

  app.post(
    '/api/integrations/google/disconnect',
    {
      ...auth,
      schema: {
        tags: ['integrations'],
        description:
          'Revokes the Google grant at Google, forgets its tokens and switches the Tasks sync off. A Google sign-in stays linked.',
        response: { 200: zGoogleIntegration },
      },
    },
    async (req) => {
      await disconnectGoogle(deps, req.user.id);
      return getGoogleIntegration(deps, req.user.id);
    },
  );

  app.put(
    '/api/integrations/google/tasks-sync',
    {
      ...auth,
      schema: {
        tags: ['integrations'],
        description:
          'Keeps reminders in Google Tasks (on) or stops (off). Turning it on needs the Tasks grant (409 google_not_connected otherwise) and syncs every pending reminder.',
        body: zGoogleTasksSync,
        response: { 200: zGoogleIntegration },
      },
    },
    async (req) => {
      await setGoogleTasksSync(deps, req.user.id, req.body.enabled);
      if (req.body.enabled) {
        for (const noteId of await reminderNoteIds(db, req.user.id)) {
          await enqueueTasksSync({ userId: req.user.id, noteId });
        }
      }
      return getGoogleIntegration(deps, req.user.id);
    },
  );

  app.post(
    '/api/notes/:id/google-docs',
    {
      ...auth,
      // Each copy is a Drive upload with the note's pictures in it.
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['integrations'],
        description:
          "Copy to Google Docs: creates a Google Doc from the note (pictures, title as a heading, body; labels stay behind) in the caller's Drive, with the notes named in the body after it. 409 google_not_connected means the Drive grant is missing or was revoked; 502 google_unavailable, that Google could not do it now.",
        params: z.object({ id: zId }),
        // `nullish`: the note alone needs no body.
        body: zCopyToGoogleDocs.nullish(),
        response: { 200: zGoogleDocCopy },
      },
    },
    async (req) => {
      const { noteIds = [], name } = req.body ?? {};
      return copyNotesToGoogleDocs(
        { ...deps, storage },
        req.user.id,
        [req.params.id, ...noteIds],
        name,
      );
    },
  );
}
