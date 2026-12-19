import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import type { App, AppDeps } from '../../src/app.js';
import { buildApp } from '../../src/app.js';
import { createAuth } from '../../src/auth/auth.js';
import type { Config } from '../../src/config.js';
import type { Db } from '../../src/db/client.js';
import { createDb } from '../../src/db/client.js';
import { createStorage, type Storage } from '../../src/lib/storage.js';
import { S3Storage } from '../../src/lib/storage-s3.js';
import { testConfig } from '../helpers.js';
import { s3Env } from '../s3-server.js';
import { TEMPLATE_DB } from './global-setup.js';

export interface TestApp {
  app: App;
  db: Db;
  config: Config;
  storage: Storage;
  close: () => Promise<void>;
  /** Sign up a user and return their session cookie header value. */
  signUp: (email: string, name?: string, password?: string) => Promise<string>;
}

/**
 * Extra app deps, built once the db/config exist — how a test stands in for
 * pg-boss (the queue is "run it now", so an assertion can await the effect).
 */
export type DepsFactory = (ctx: { db: Db; config: Config }) => Partial<AppDeps>;

export async function createTestApp(
  envOverrides: Partial<NodeJS.ProcessEnv> = {},
  depsFactory?: DepsFactory,
): Promise<TestApp> {
  const adminDbUrl = inject('adminDbUrl');
  const s3Test = inject('s3Test');
  const dbName = `t_${randomUUID().replaceAll('-', '')}`;

  const admin = new pg.Client({ connectionString: adminDbUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName} TEMPLATE ${TEMPLATE_DB}`);
  await admin.end();

  const dbUrl = new URL(adminDbUrl);
  dbUrl.pathname = `/${dbName}`;

  const config = testConfig({
    DATABASE_URL: dbUrl.toString(),
    STORAGE_DIR: `${process.env.TMPDIR ?? '/tmp'}/openkeep-test-storage-${dbName}`,
    // OPENKEEP_TEST_STORAGE=s3 puts every app of the run on the bucket, one folder each.
    ...(s3Test ? s3Env({ ...s3Test, keyPrefix: `${dbName}/` }) : {}),
    ...envOverrides,
  });
  const { pool, db } = createDb(config.DATABASE_URL);
  const auth = createAuth(config, db);
  const storage = createStorage(config);
  await storage.init();
  const app = await buildApp(config, {
    db,
    pool,
    auth,
    storage,
    ...(depsFactory ? depsFactory({ db, config }) : {}),
  });

  const signUp = async (email: string, name = 'Test User', password = 'password-123') => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      payload: { email, password, name },
    });
    if (res.statusCode !== 200) {
      throw new Error(`sign-up failed: ${res.statusCode} ${res.body}`);
    }
    const cookies = res.cookies.map((c) => `${c.name}=${c.value}`);
    if (cookies.length === 0) throw new Error('sign-up returned no cookies');
    return cookies.join('; ');
  };

  return {
    app,
    db,
    config,
    storage,
    signUp,
    close: async () => {
      await app.close();
      await pool.end();
      if (storage instanceof S3Storage) storage.destroy();
    },
  };
}
