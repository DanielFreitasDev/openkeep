import type { FastifyReply } from 'fastify';
import { type AttachmentFile, attachmentDisposition } from './service.js';

/**
 * A file's bytes, whole or the part that was asked for. Media players ask in
 * parts: without them no browser moves to another point of a recording, and
 * Safari does not play it at all.
 */
export function sendAttachment(reply: FastifyReply, file: AttachmentFile): FastifyReply {
  reply
    .header('content-type', file.mime)
    .header('content-length', file.size)
    .header('accept-ranges', 'bytes')
    .header('cache-control', 'private, max-age=31536000, immutable')
    .header('x-content-type-options', 'nosniff');
  if (file.part) {
    const { start, end, of } = file.part;
    reply.code(206).header('content-range', `bytes ${start}-${end}/${of}`);
  }
  // A file is downloaded, never rendered on our origin (DECISIONS #31).
  if (file.download) reply.header('content-disposition', attachmentDisposition(file.download));
  return reply.send(file.stream);
}
