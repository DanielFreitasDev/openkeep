import { zAttachment, zId, zImageTextResult } from '@openkeep/shared';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Db } from '../../db/client.js';
import type { Storage } from '../../lib/storage.js';
import type { Realtime } from '../../realtime/registry.js';
import { contentAudience } from '../../realtime/registry.js';
import { toAttachmentDto } from '../attachments/service.js';
import type { MediaText } from './service.js';
import * as svc from './service.js';

const zParams = z.object({ id: zId });

export function registerMediaTextRoutes(
  app: App,
  db: Db,
  storage: Storage,
  realtime: Realtime,
  mediaText: MediaText,
): void {
  const originOf = (req: { headers: Record<string, unknown> }) =>
    req.headers['x-client-id'] as string | undefined;

  app.post(
    '/api/notes/:id/image-text',
    {
      preHandler: [app.requireAuth],
      // Each call may run the OCR engine once per image on the note.
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        description:
          'Keep\'s "Grab image text": the text of every image and drawing on the note, in display ' +
          'order, read with the OCR engine of this instance (images not read yet are read now; a ' +
          'drawing is read as it stands, in the place of the photo it was drawn over). ' +
          'Nothing is written to the note: the client inserts the text through the normal edit path. ' +
          '409 media_text_unavailable when this server has no OCR engine; 502 media_text_failed ' +
          'when the engine fails on an image.',
        params: zParams,
        response: { 200: zImageTextResult },
      },
    },
    async (req) => {
      const { result, changed } = await svc.grabImageText(
        db,
        storage,
        mediaText.engines,
        req.user.id,
        req.params.id,
        req.log,
      );
      if (changed.length > 0) {
        const audience = await contentAudience(db, req.params.id);
        for (const row of changed) {
          realtime.publishToUsers(audience, {
            type: 'attachment.updated',
            payload: { noteId: row.noteId, attachment: toAttachmentDto(row) },
          });
        }
      }
      return result;
    },
  );

  app.post(
    '/api/attachments/:id/transcript',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        description:
          'Transcribe a recording (again): after a failure, or after its transcript was removed. ' +
          'Answers at once with status `pending`; the transcript arrives as an `attachment.updated` event.',
        params: zParams,
        response: { 202: zAttachment },
      },
    },
    async (req, reply) => {
      const row = await svc.requestTranscript(db, mediaText, req.user.id, req.params.id);
      const attachment = toAttachmentDto(row);
      realtime.publishToUsers(
        await contentAudience(db, row.noteId),
        { type: 'attachment.updated', payload: { noteId: row.noteId, attachment } },
        originOf(req),
      );
      await mediaText.enqueue(row.id);
      return reply.status(202).send(attachment);
    },
  );

  app.delete(
    '/api/attachments/:id/transcript',
    {
      preHandler: [app.requireAuth],
      schema: {
        tags: ['attachments'],
        description:
          'Remove the transcript of a recording. It stays removed until somebody asks for it again.',
        params: zParams,
        response: { 200: zAttachment },
      },
    },
    async (req) => {
      const row = await svc.removeTranscript(db, req.user.id, req.params.id);
      const attachment = toAttachmentDto(row);
      realtime.publishToUsers(
        await contentAudience(db, row.noteId),
        { type: 'attachment.updated', payload: { noteId: row.noteId, attachment } },
        originOf(req),
      );
      return attachment;
    },
  );
}
