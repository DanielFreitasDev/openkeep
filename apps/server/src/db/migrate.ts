import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { poolConfig } from './client.js';

/**
 * A migration may rebuild an index over a large instance, so it gets far longer than an
 * app query. Hitting this limit fails the boot loudly instead of hanging it. The server
 * keeps running the statement until it finishes; Drizzle applies the pending batch in
 * one transaction, so the batch then rolls back rather than leaving a half-migrated schema.
 */
export const MIGRATION_QUERY_TIMEOUT_MS = 30 * 60_000;

/** Locate the committed drizzle migrations folder from dev (src/) or a bundle (dist/). */
export function migrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'drizzle'),
    path.resolve(here, '../../drizzle'),
    path.resolve(here, '../drizzle'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'meta', '_journal.json'))) return c;
  }
  throw new Error(`drizzle migrations folder not found (looked in: ${candidates.join(', ')})`);
}

export async function runMigrations(
  databaseUrl: string,
  folder: string = migrationsFolder(),
): Promise<void> {
  const pool = new pg.Pool(
    poolConfig(databaseUrl, { max: 1, queryTimeoutMs: MIGRATION_QUERY_TIMEOUT_MS }),
  );
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}

// Allow `pnpm db:migrate` (tsx src/db/migrate.ts).
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { loadDotenv, loadConfig } = await import('../config.js');
  loadDotenv();
  const config = loadConfig();
  await runMigrations(config.DATABASE_URL);
  console.info('migrations applied');
}
