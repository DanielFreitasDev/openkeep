import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { SMTPServerDataStream, SMTPServerError } from 'smtp-server';
import { SMTPServer } from 'smtp-server';
import { InboundRejection, SMTP_REPLY } from './rejection.js';
import type { InboundContext } from './service.js';
import { checkRecipient, ingestMessage } from './service.js';

export interface SmtpReceiver {
  /** The port actually bound — what a test with `port: 0` needs to know. */
  port: number;
  close: () => Promise<void>;
}

export interface SmtpReceiverOptions {
  host: string;
  port: number;
  tlsKeyFile?: string | undefined;
  tlsCertFile?: string | undefined;
}

/** A recipient list is for one person's notes, not a mailing list. */
const MAX_RECIPIENTS = 5;
const MAX_CLIENTS = 50;

function smtpError(rejection: InboundRejection): SMTPServerError {
  const { code, message } = SMTP_REPLY[rejection.kind];
  const err: SMTPServerError = new Error(message);
  err.responseCode = code;
  return err;
}

/**
 * Reads the DATA stream into memory up to the limit. Past it the bytes are
 * counted and dropped: smtp-server keeps feeding the stream to the end so the
 * dialogue stays in sync, and the answer is the 552 below.
 */
function collect(stream: SMTPServerDataStream, limit: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () =>
      resolve(size > limit || stream.sizeExceeded ? null : Buffer.concat(chunks)),
    );
  });
}

/**
 * The built-in receiver: a public-facing SMTP listener that only ever says yes
 * to `notes+<token>@<domain>` for a token an account currently holds.
 *
 *  - It is not a relay and cannot become one: AUTH is off and every RCPT that
 *    is not one of our addresses is refused, so there is no way to hand it
 *    mail for anyone else.
 *  - Unknown or switched-off tokens are refused at RCPT TO (550), before the
 *    sender spends any bandwidth on the message.
 *  - The sender check needs the headers, so it happens after DATA.
 *  - STARTTLS is offered only with a certificate of the operator's own: the
 *    library's built-in one has a published private key.
 */
export function startSmtpReceiver(
  ctx: Omit<InboundContext, 'via' | 'remote'>,
  options: SmtpReceiverOptions,
): Promise<SmtpReceiver> {
  const inbound = ctx.config.inbound;
  if (!inbound) return Promise.reject(new Error('inbound email is not configured'));
  const tls =
    options.tlsKeyFile && options.tlsCertFile
      ? {
          key: readFileSync(options.tlsKeyFile),
          cert: readFileSync(options.tlsCertFile),
        }
      : null;

  const server = new SMTPServer({
    name: inbound.domain,
    banner: 'OpenKeep',
    secure: false,
    ...(tls ?? {}),
    disabledCommands: tls ? ['AUTH'] : ['AUTH', 'STARTTLS'],
    authOptional: true,
    size: inbound.maxSizeBytes,
    rejectOversized: true,
    maxRecipients: MAX_RECIPIENTS,
    maxClients: MAX_CLIENTS,
    // A person's phone mail app is not what talks to this port; mail servers do,
    // and they have no reason to linger.
    socketTimeout: 60_000,
    closeTimeout: 3_000,
    disableReverseLookup: true,
    logger: false,
    onRcptTo(address, _session, callback) {
      checkRecipient(ctx.db, ctx.config, address.address).then(
        (rejection) => {
          if (!rejection) return callback();
          ctx.log.warn({ via: 'smtp', reason: rejection.kind }, 'inbound email recipient refused');
          callback(smtpError(rejection));
        },
        (err: unknown) => {
          ctx.log.error({ err }, 'inbound email recipient check failed');
          callback(smtpError(new InboundRejection('unavailable')));
        },
      );
    },
    onData(stream, session, callback) {
      void (async () => {
        const raw = await collect(stream, inbound.maxSizeBytes);
        if (raw === null) return callback(smtpError(new InboundRejection('too_large')));

        const results = await ingestMessage(
          { ...ctx, via: 'smtp', remote: session.remoteAddress },
          raw,
          session.envelope.rcptTo.map((r) => r.address),
        );
        // Several recipients share one answer. Any delivery that can still
        // heal makes the whole message retry — safe, the Message-ID ledger
        // turns the part that already worked into a no-op — and otherwise a
        // single success is a success: the rest is in the log.
        const delivered = results.some((r) => r.status !== 'rejected');
        const rejections = results.flatMap((r) => (r.status === 'rejected' ? [r.rejection] : []));
        const transient = rejections.find((r) => r.kind === 'unavailable');
        if (transient) return callback(smtpError(transient));
        if (!delivered && rejections[0]) return callback(smtpError(rejections[0]));
        callback(null, 'Message accepted');
      })().catch((err: unknown) => {
        ctx.log.error({ err }, 'inbound email DATA handling failed');
        callback(smtpError(new InboundRejection('unavailable')));
      });
    },
  });

  return new Promise((resolve, reject) => {
    server.on('error', (err) => {
      // Before listening this is a failed bind and must fail the boot; after,
      // it is a single bad connection, which the server survives.
      ctx.log.error({ err }, 'inbound SMTP server error');
      reject(err);
    });
    server.listen(options.port, options.host, () => {
      const { port } = server.server.address() as AddressInfo;
      ctx.log.info(
        { host: options.host, port, tls: tls !== null },
        'inbound SMTP receiver listening',
      );
      resolve({
        port,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}
