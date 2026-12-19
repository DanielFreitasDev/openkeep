import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { loadConfig, loadDotenv } from '../config.js';
import { createDb } from '../db/client.js';
import { noteEmbeddings } from '../db/schema/ai.js';
import { user } from '../db/schema/auth.js';
import { notes } from '../db/schema/notes.js';
import { sweepIndex } from '../modules/ai/indexing.js';
import { AiService } from '../modules/ai/service.js';

const USAGE = `Bring the note embeddings (searching by meaning, label suggestions) up to date.

  ai:reindex [--user <email>] [--force] [--batch N]

  --user <email>  Only the notes this account owns.
  --force         Drop the existing vectors first, so every note is embedded again
                  (after changing AI_EMBEDDING_DOCUMENT_PREFIX, for instance; a new
                  AI_EMBEDDING_MODEL is picked up without it).
  --batch N       Notes per round (default 100).

Only notes whose owner turned AI features on are sent, and never a protected note. The
server's own sweep does the same every 10 minutes; this runs it now, to the end.
Exit code: 0 done, 1 the provider failed (run again to resume), 2 bad usage.
`;

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      user: { type: 'string' },
      force: { type: 'boolean', default: false },
      batch: { type: 'string', default: '100' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  const batch = Number(values.batch);
  if (values.help || !Number.isInteger(batch) || batch < 1 || batch > 10_000) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }

  loadDotenv();
  const config = loadConfig();
  if (!config.ai?.embeddings) {
    console.error('No embedding model is configured (AI_BASE_URL + AI_EMBEDDING_MODEL).');
    return 2;
  }
  const ai = AiService.fromConfig(config.ai);
  const { pool, db } = createDb(config.DATABASE_URL);
  try {
    let ownerId: string | undefined;
    if (values.user) {
      const [found] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(sql`lower(${user.email})`, values.user.toLowerCase()));
      if (!found) {
        console.error(`No account with the e-mail ${values.user}.`);
        return 2;
      }
      ownerId = found.id;
    }
    if (values.force) {
      const owned = ownerId
        ? sql`${noteEmbeddings.noteId} IN (SELECT ${notes.id} FROM ${notes} WHERE ${notes.ownerId} = ${ownerId})`
        : sql`true`;
      const dropped = await db
        .delete(noteEmbeddings)
        .where(owned)
        .returning({ id: noteEmbeddings.noteId });
      console.info(`Dropped ${dropped.length} vectors.`);
    }

    const total = { indexed: 0, removed: 0, unchanged: 0 };
    for (;;) {
      const round = await sweepIndex(db, ai, { limit: batch, ownerId });
      total.indexed += round.indexed;
      total.removed += round.removed;
      total.unchanged += round.unchanged;
      console.info(
        `indexed ${total.indexed}, unchanged ${total.unchanged}, removed ${total.removed}`,
      );
      if (round.indexed + round.removed + round.unchanged === 0) break;
    }
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    return 1;
  } finally {
    await pool.end();
  }
}

// `pnpm --filter @openkeep/server ai:reindex …` (tsx) or `node dist/ai-reindex.js …`.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main();
}
