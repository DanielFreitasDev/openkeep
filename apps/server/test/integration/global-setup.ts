import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import type { S3Config } from '../../src/config.js';
import { runMigrations } from '../../src/db/migrate.js';
import { startS3Server } from '../s3-server.js';

declare module 'vitest' {
  interface ProvidedContext {
    /** Connection string to the container's admin database. */
    adminDbUrl: string;
    /**
     * The shared bucket when the suite runs with OPENKEEP_TEST_STORAGE=s3 (the whole
     * integration suite on the S3 driver); null on the default disk run.
     */
    s3Test: S3Config | null;
  }
}

export const TEMPLATE_DB = 'openkeep_template';

/**
 * One Postgres 18 container per test run. Migrations are applied once to a
 * template database; each test file clones it (CREATE DATABASE … TEMPLATE …)
 * for fast, fully isolated schemas.
 */
export default async function globalSetup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:18-alpine').start();
  const adminUrl = container.getConnectionUri();

  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${TEMPLATE_DB}`);
  await admin.end();

  const templateUrl = new URL(adminUrl);
  templateUrl.pathname = `/${TEMPLATE_DB}`;
  await runMigrations(templateUrl.toString());

  project.provide('adminDbUrl', adminUrl);

  const s3 = process.env.OPENKEEP_TEST_STORAGE === 's3' ? await startS3Server() : null;
  project.provide('s3Test', s3 ? await s3.newBucket() : null);

  return async () => {
    await s3?.stop();
    await container.stop();
  };
}
