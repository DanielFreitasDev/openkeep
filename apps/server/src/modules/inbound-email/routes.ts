import { zEmailToNote, zEmailToNoteSenders, zInboundEmailResult } from '@openkeep/shared';
import type { FastifyRequest } from 'fastify';
import type { App } from '../../app.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { AppError, errors } from '../../lib/errors.js';
import type { Storage } from '../../lib/storage.js';
import { rejectPatAuth } from '../../plugins/auth.js';
import type { Realtime } from '../../realtime/registry.js';
import type { RejectionKind } from './rejection.js';
import { HTTP_STATUS, InboundRejection } from './rejection.js';
import * as svc from './service.js';

const REJECTION_TITLES: Record<RejectionKind, string> = {
  disabled: 'Not Found',
  unknown_recipient: 'No such recipient',
  sender_not_allowed: 'Sender not allowed',
  unauthenticated: 'Sender not authenticated',
  too_large: 'Message too large',
  empty: 'Nothing to keep',
  malformed: 'Malformed message',
  quota_exceeded: 'Storage quota reached',
  unavailable: 'Temporarily unavailable',
};

function toAppError(rejection: InboundRejection): AppError {
  const status = HTTP_STATUS[rejection.kind];
  const code =
    rejection.kind === 'disabled' || rejection.kind === 'unknown_recipient'
      ? 'not_found'
      : rejection.kind === 'sender_not_allowed' || rejection.kind === 'unauthenticated'
        ? 'forbidden'
        : rejection.kind === 'too_large'
          ? 'payload_too_large'
          : rejection.kind === 'quota_exceeded'
            ? 'storage_quota_exceeded'
            : rejection.kind === 'unavailable'
              ? 'internal_error'
              : 'bad_request';
  return new AppError(status, code, REJECTION_TITLES[rejection.kind]);
}

/** `X-Envelope-To` may repeat or be a comma list; a relay sends whichever it likes. */
function envelopeRecipients(req: FastifyRequest): string[] {
  const header = req.headers['x-envelope-to'];
  const values = Array.isArray(header) ? header : header === undefined ? [] : [header];
  return values
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter((v) => v !== '');
}

export function registerInboundEmailRoutes(
  app: App,
  db: Db,
  config: Config,
  storage: Storage,
  realtime: Realtime,
): void {
  // Session-only, like every other place a credential is minted: a personal
  // access token has no business rotating the address that writes into the account.
  const auth = { preHandler: [app.requireAuth, rejectPatAuth] };

  app.get(
    '/api/email-to-note',
    {
      ...auth,
      schema: {
        tags: ['email-to-note'],
        description: "This account's note-by-email address, allowed senders and availability.",
        response: { 200: zEmailToNote },
      },
    },
    async (req) => svc.getEmailToNote(db, config, req.user.id),
  );

  app.post(
    '/api/email-to-note',
    {
      ...auth,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags: ['email-to-note'],
        description:
          'Turns the address on, or replaces it with a new one when it is already on (the old address stops working at once).',
        response: { 200: zEmailToNote },
      },
    },
    async (req) => svc.enableOrRotate(db, config, req.user.id, req.user.email),
  );

  app.delete(
    '/api/email-to-note',
    {
      ...auth,
      schema: {
        tags: ['email-to-note'],
        description: 'Turns the address off. The allowed senders are kept.',
        response: { 200: zEmailToNote },
      },
    },
    async (req) => svc.disable(db, config, req.user.id),
  );

  app.put(
    '/api/email-to-note/senders',
    {
      ...auth,
      schema: {
        tags: ['email-to-note'],
        description: 'Replaces the list of From addresses allowed to write to the address.',
        body: zEmailToNoteSenders,
        response: { 200: zEmailToNote },
      },
    },
    async (req) => svc.setSenders(db, config, req.user.id, req.body.senders),
  );

  // The second adapter. A relay or mail provider that cannot speak SMTP to us
  // (or sits in front of this instance) POSTs the message here as it is.
  // The parser hands the body over untouched: no decoding, no charset guessing.
  const maxBytes = config.inbound?.maxSizeBytes ?? 1024 * 1024;
  app.addContentTypeParser(
    'message/rfc822',
    { parseAs: 'buffer', bodyLimit: maxBytes },
    (_req, body, done) => done(null, body),
  );

  app.post(
    '/api/inbound/email',
    {
      bodyLimit: maxBytes,
      config: { rateLimit: { max: 300, timeWindow: '1 minute' } },
      // Authenticated before the body is read: a stranger must not be able to
      // make this process buffer fifteen megabytes. A switched-off adapter is
      // indistinguishable from a route that does not exist.
      onRequest: async (req) => {
        const expected = config.inbound?.httpSecret;
        if (!expected) throw errors.notFound();
        const header = req.headers.authorization;
        const given = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
        if (!svc.secretMatches(given, expected)) throw errors.unauthorized();
      },
      schema: {
        tags: ['email-to-note'],
        description:
          'Adapter for relays and mail providers: the raw RFC 822 message as the body (`Content-Type: message/rfc822`), the recipient in `X-Envelope-To`, and `Authorization: Bearer <INBOUND_EMAIL_HTTP_SECRET>`. Disabled (404) unless the instance sets that secret and a domain.',
        response: { 200: zInboundEmailResult, 201: zInboundEmailResult },
      },
    },
    async (req, reply) => {
      const body: unknown = req.body;
      if (!Buffer.isBuffer(body)) {
        throw errors.unsupportedMediaType('Send the message with Content-Type: message/rfc822');
      }
      const results = await svc.ingestMessage(
        { db, storage, realtime, config, log: req.log, via: 'http', remote: req.ip },
        body,
        envelopeRecipients(req),
      );

      const created = results.flatMap((r) => (r.status === 'created' ? [r.noteId] : []));
      if (created.length > 0)
        return reply.status(201).send({ status: 'created', noteIds: created });
      if (results.some((r) => r.status === 'duplicate')) {
        return reply.status(200).send({ status: 'duplicate', noteIds: [] });
      }
      // Transient first, so a relay that retries does so for the one failure that can heal.
      const rejections = results.flatMap((r) => (r.status === 'rejected' ? [r.rejection] : []));
      const first = rejections.find((r) => r.kind === 'unavailable') ?? rejections[0];
      throw toAppError(first ?? new InboundRejection('unavailable'));
    },
  );
}
