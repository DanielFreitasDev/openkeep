import { sql } from 'drizzle-orm';
import { boolean, check, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Instance-wide policy the owner can flip at runtime — one row, always.
 *
 * Everything else about who administers the instance lives in the env
 * (`ADMIN_EMAILS`), on purpose: an admin flag in a table is a privilege an
 * attacker with SQL can grant themselves, and it needs a bootstrap answer for
 * the empty database. What *does* need a row is state the panel writes, and so
 * far that is exactly one switch. Missing row = the defaults below.
 */
export const instanceSettings = pgTable(
  'instance_settings',
  {
    id: text().primaryKey().default('singleton'),
    /** Off closes public sign-up (email and OAuth alike) to new users. */
    signupEnabled: boolean().notNull().default(true),
    /**
     * When the "an admin address must be proven" rule arrived (DECISIONS #68),
     * written once by its migration. An ADMIN_EMAILS account created before it
     * keeps the panel without proof — on an upgraded instance that is the real
     * admin, who registered before anyone could squat the address; on a fresh
     * install it predates every account, so nobody is grandfathered. Null (the
     * row deleted by hand) grandfathers nobody either.
     */
    adminProofCutoff: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [check('instance_settings_singleton_check', sql`${t.id} = 'singleton'`)],
);
