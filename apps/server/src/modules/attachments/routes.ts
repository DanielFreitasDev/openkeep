import type { MultipartFile } from '@fastify/multipart';
import multipart from '@fastify/multipart';
import type { DrawingData } from '@openkeep/shared';
import { LIMITS, zAttachment, zDrawingData, zId } from '@openkeep/shared';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import type { Realtime } from '../../realtime/registry.js';
import { contentAudience } from '../../realtime/registry.js';
import type { MediaText } from '../media-text/service.js';
import { markQueued } from '../media-text/service.js';
import { assertNoteAccess } from '../notes/access.js';
import { sendAttachment } from './send.js';
import * as svc from './service.js';

const zNoteParams = z.object({ id: zId });
const zAttachmentParams = z.object({ id: zId });
/**
 * `id`: a client-generated attachment id. Sent by an upload that waited in the
 * browser's offline queue, so retrying it after a dropped response returns the
 * attachment the first attempt stored (200) instead of creating a second one.
 */
const zUploadQuery = z.object({ id: zId.optional() });
const uploadResponses = { 200: zAttachment, 201: zAttachment };
/** `after`: the attachment a new drawing comes right after, instead of the note's last. */
const zDrawingUploadQuery = zUploadQuery.extend({ after: zId.optional() });

/**
 * Drawing uploads are multipart: a `drawing` JSON field (sent before the file
 * so busboy has buffered it by the time the file part resolves) + the PNG
 * render as the file. Validated here — multipart bypasses the schema layer.
 */
async function readDrawingMultipart(req: {
  file: () => Promise<MultipartFile | undefined>;
}): Promise<{ file: Buffer; drawing: DrawingData }> {
  const part = await req.file();
  if (!part) throw errors.badRequest('Expected a multipart file field');
  const data = await part.toBuffer();
  const field = part.fields.drawing;
  const raw = field && !Array.isArray(field) && field.type === 'field' ? String(field.value) : null;
  if (!raw) throw errors.badRequest('Expected a drawing JSON field');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw errors.badRequest('Invalid drawing JSON');
  }
  const parsed = zDrawingData.safeParse(json);
  if (!parsed.success) throw errors.badRequest('Invalid drawing data');
  return { file: data, drawing: parsed.data };
}

export async function registerAttachmentRoutes(
  app: App,
  db: Db,
  storage: Storage,
  realtime: Realtime,
  config: Config,
  mediaText: MediaText,
): Promise<void> {
  const originOf = (req: { headers: Record<string, unknown> }) =>
    req.headers['x-client-id'] as string | undefined;
  // The account allowance every upload here is measured against (DECISIONS #33).
  const quota = { quotaBytes: config.storageQuotaBytes };
  /**
   * Hand a fresh image or recording to the text engine. The upload has
   * already succeeded, so a queue hiccup must not turn it into an error: the
   * row stays `pending` and the background pass queues it again.
   */
  const enqueueText = async (
    attachmentId: string,
    log: { warn: (o: object, m: string) => void },
  ) => {
    try {
      await mediaText.enqueue(attachmentId);
    } catch (err) {
      log.warn({ err, attachmentId }, 'could not queue the attachment text read');
    }
  };
  /**
   * A retried upload (same client id) answers with what the first attempt
   * stored. Access is checked first, exactly as a fresh upload would be, so
   * the lookup never tells a stranger anything about somebody else's note.
   */
  const replay = async (userId: string, noteId: string, id: string | undefined) => {
    if (!id) return null;
    await assertNoteAccess(db, userId, noteId, 'editor');
    return svc.findReplayedUpload(db, noteId, id);
  };
  await app.register(multipart, {
    limits: {
      fileSize: LIMITS.imageMaxBytes,
      files: 1,
      fields: 2,
      fieldSize: LIMITS.drawingDataMaxBytes,
    },
  });

  app.post(
    '/api/notes/:id/attachments',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        params: zNoteParams,
        querystring: zUploadQuery,
        response: uploadResponses,
      },
    },
    async (req, reply) => {
      const file = await req.file();
      if (!file) throw errors.badRequest('Expected a multipart file field');
      const data = await file.toBuffer();
      const replayed = await replay(req.user.id, req.params.id, req.query.id);
      if (replayed) return reply.status(200).send(replayed);
      const uploaded = await svc.uploadImage(db, storage, req.user.id, req.params.id, data, {
        ...quota,
        id: req.query.id,
      });
      const attachment = await markQueued(db, mediaText.engines, uploaded);
      // Only the request that moved the row to `pending` queues the read: two
      // attempts of one upload that race past `replay` must not read it twice.
      const queued = uploaded.textStatus !== 'pending' && attachment.textStatus === 'pending';
      realtime.publishToUsers(
        await contentAudience(db, req.params.id),
        { type: 'attachment.added', payload: { noteId: req.params.id, attachment } },
        originOf(req),
      );
      // After the announcement: nobody may hear "read" before "added".
      if (queued) await enqueueText(attachment.id, req.log);
      return reply.status(201).send(attachment);
    },
  );

  app.post(
    '/api/notes/:id/audio',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        params: zNoteParams,
        querystring: zUploadQuery,
        response: uploadResponses,
      },
    },
    async (req, reply) => {
      // The plugin's global cap is the image one; audio is allowed to be
      // bigger, so this route raises it for its own request. Without the
      // override busboy would truncate a long recording at 10 MB and the
      // sniffer would then reject a file that was merely cut short.
      const file = await req.file({ limits: { fileSize: LIMITS.audioMaxBytes } });
      if (!file) throw errors.badRequest('Expected a multipart file field');
      const data = await file.toBuffer();
      const replayed = await replay(req.user.id, req.params.id, req.query.id);
      if (replayed) return reply.status(200).send(replayed);
      const uploaded = await svc.uploadAudio(db, storage, req.user.id, req.params.id, data, {
        ...quota,
        id: req.query.id,
      });
      const attachment = await markQueued(db, mediaText.engines, uploaded);
      // Only the request that moved the row to `pending` queues the read: two
      // attempts of one upload that race past `replay` must not read it twice.
      const queued = uploaded.textStatus !== 'pending' && attachment.textStatus === 'pending';
      realtime.publishToUsers(
        await contentAudience(db, req.params.id),
        { type: 'attachment.added', payload: { noteId: req.params.id, attachment } },
        originOf(req),
      );
      if (queued) await enqueueText(attachment.id, req.log);
      return reply.status(201).send(attachment);
    },
  );

  app.post(
    '/api/notes/:id/files',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        description:
          'Attach an arbitrary file (PDF, office document, archive, text). Magic bytes decide the container and the extension names the format.',
        params: zNoteParams,
        querystring: zUploadQuery,
        response: uploadResponses,
      },
    },
    async (req, reply) => {
      // Like audio, files carry their own byte cap, and busboy has to be told
      // per request — otherwise it truncates and the sniffer then rejects a
      // file whose only problem was being cut short.
      const file = await req.file({ limits: { fileSize: LIMITS.fileMaxBytes } });
      if (!file) throw errors.badRequest('Expected a multipart file field');
      const data = await file.toBuffer();
      const replayed = await replay(req.user.id, req.params.id, req.query.id);
      if (replayed) return reply.status(200).send(replayed);
      // The name arrives with the part; there is no separate field to trust.
      const attachment = await svc.uploadFile(
        db,
        storage,
        req.user.id,
        req.params.id,
        data,
        file.filename ?? '',
        { ...quota, id: req.query.id },
      );
      realtime.publishToUsers(
        await contentAudience(db, req.params.id),
        { type: 'attachment.added', payload: { noteId: req.params.id, attachment } },
        originOf(req),
      );
      return reply.status(201).send(attachment);
    },
  );

  app.post(
    '/api/notes/:id/drawings',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['attachments'],
        params: zNoteParams,
        querystring: zDrawingUploadQuery,
        response: uploadResponses,
      },
    },
    async (req, reply) => {
      const { file, drawing } = await readDrawingMultipart(req);
      const noteId = req.params.id;
      const { id, after } = req.query;
      // Sent again after an answer that got lost, it may hold ink added since:
      // unlike a photo's, the bytes of this attempt are the ones that count.
      const replayed = await replay(req.user.id, noteId, id);
      if (replayed) {
        const { attachment } = await svc.updateDrawing(
          db,
          storage,
          req.user.id,
          replayed.id,
          file,
          drawing,
          { ...quota, id },
        );
        realtime.publishToUsers(
          await contentAudience(db, noteId),
          { type: 'attachment.updated', payload: { noteId, attachment } },
          originOf(req),
        );
        return reply.status(200).send(attachment);
      }
      const attachment = await svc.uploadDrawing(db, storage, req.user.id, noteId, file, drawing, {
        ...quota,
        id,
        after,
      });
      realtime.publishToUsers(
        await contentAudience(db, noteId),
        { type: 'attachment.added', payload: { noteId, attachment, ...(after ? { after } : {}) } },
        originOf(req),
      );
      return reply.status(201).send(attachment);
    },
  );

  app.put(
    '/api/attachments/:id/drawing',
    {
      preHandler: [app.requireAuth],
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { tags: ['attachments'], params: zAttachmentParams, response: { 200: zAttachment } },
    },
    async (req) => {
      const { file, drawing } = await readDrawingMultipart(req);
      const { attachment, noteId } = await svc.updateDrawing(
        db,
        storage,
        req.user.id,
        req.params.id,
        file,
        drawing,
        quota,
      );
      realtime.publishToUsers(
        await contentAudience(db, noteId),
        { type: 'attachment.updated', payload: { noteId, attachment } },
        originOf(req),
      );
      return attachment;
    },
  );

  app.get(
    '/api/attachments/:id/drawing',
    {
      preHandler: [app.requireAuth],
      schema: { tags: ['attachments'], params: zAttachmentParams, response: { 200: zDrawingData } },
    },
    async (req) => svc.getDrawingData(db, req.user.id, req.params.id),
  );

  app.get(
    '/api/attachments/:id/file',
    { preHandler: [app.requireAuth], schema: { tags: ['attachments'], params: zAttachmentParams } },
    async (req, reply) =>
      sendAttachment(
        reply,
        await svc.openAttachment(
          db,
          storage,
          req.user.id,
          req.params.id,
          'file',
          req.headers.range,
        ),
      ),
  );

  app.get(
    '/api/attachments/:id/thumb',
    { preHandler: [app.requireAuth], schema: { tags: ['attachments'], params: zAttachmentParams } },
    async (req, reply) =>
      sendAttachment(
        reply,
        await svc.openAttachment(db, storage, req.user.id, req.params.id, 'thumb'),
      ),
  );

  app.delete(
    '/api/attachments/:id',
    {
      preHandler: [app.requireAuth],
      schema: { tags: ['attachments'], params: zAttachmentParams, response: { 204: z.null() } },
    },
    async (req, reply) => {
      const noteId = await svc.noteIdOfAttachment(db, req.user.id, req.params.id);
      await svc.deleteAttachment(db, storage, req.user.id, req.params.id);
      if (noteId) {
        realtime.publishToUsers(
          await contentAudience(db, noteId),
          { type: 'attachment.removed', payload: { noteId, attachmentId: req.params.id } },
          originOf(req),
        );
      }
      return reply.status(204).send(null);
    },
  );
}
