import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConfig, loadDotenv } from '../config.js';
import { createDb } from '../db/client.js';
import { isAdminAddress, verifyAccountEmail } from '../modules/admin/service.js';

const USAGE = `Mark a password account's e-mail address as verified, so an address listed in
ADMIN_EMAILS gets the Administration panel.

  admin:verify-email --email <address> < password

The account's password is read from standard input (the first line). It is asked for
on purpose: if somebody else registered the address first, their account must not be
the one that turns into the administrator. Accounts created through Google, GitHub or
your OIDC provider are verified by the provider and need none of this.
Exit code: 0 verified (or already was), 1 refused, 2 bad usage.
`;

async function readFirstLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
    if (Buffer.concat(chunks).includes(10)) break;
  }
  return (Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '').trimEnd();
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help || !values.email) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  if (process.stdin.isTTY) process.stderr.write('Password for this account: ');
  const password = await readFirstLine();
  if (password === '') {
    console.error('No password was given on standard input.');
    return 2;
  }

  loadDotenv();
  const config = loadConfig();
  const { pool, db } = createDb(config.DATABASE_URL);
  try {
    const outcome = await verifyAccountEmail(db, values.email, password);
    const messages: Record<typeof outcome, string> = {
      verified: `Verified ${values.email}.`,
      'already-verified': `${values.email} is already verified.`,
      'no-account': `No account with the e-mail ${values.email}.`,
      'no-password': `${values.email} has no password; sign in through a provider that verifies the address.`,
      'wrong-password': 'Wrong password: nothing was changed.',
    };
    const ok = outcome === 'verified' || outcome === 'already-verified';
    if (ok) {
      console.info(messages[outcome]);
      if (!isAdminAddress(config, values.email)) {
        console.warn('The address is not in ADMIN_EMAILS, so it still has no admin panel.');
      }
      return 0;
    }
    console.error(messages[outcome]);
    return 1;
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    return 1;
  } finally {
    await pool.end();
  }
}

// `pnpm --filter @openkeep/server admin:verify-email …` (tsx) or `node dist/admin-verify-email.js …`.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main();
}
