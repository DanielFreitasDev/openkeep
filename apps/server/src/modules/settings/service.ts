import type { TipId, UserSettings, UserSettingsPatch } from '@openkeep/shared';
import { TIP_IDS } from '@openkeep/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { userSettings } from '../../db/schema/settings.js';
import { errors } from '../../lib/errors.js';

type SettingsRow = typeof userSettings.$inferSelect;

function toDto(row: SettingsRow): UserSettings {
  return {
    addItemsToBottom: row.addItemsToBottom,
    moveCheckedToBottom: row.moveCheckedToBottom,
    richLinkPreviews: row.richLinkPreviews,
    sharingEnabled: row.sharingEnabled,
    reminderMorning: row.reminderMorning,
    reminderAfternoon: row.reminderAfternoon,
    reminderEvening: row.reminderEvening,
    timezone: row.timezone,
    language: row.language,
    viewMode: row.viewMode as UserSettings['viewMode'],
    noteSort: row.noteSort as UserSettings['noteSort'],
    savedSearches: row.savedSearches,
    openkeepExtras: row.openkeepExtras,
    errorReports: row.errorReports,
    // A tip retired in a later release may still sit in the column: it no
    // longer means anything to the client, so it is not sent.
    dismissedTips: row.dismissedTips.filter((id): id is TipId =>
      (TIP_IDS as readonly string[]).includes(id),
    ),
    aiEnabled: row.aiEnabled,
    reflowNarrow: row.reflowNarrow,
  };
}

/** Fetch settings, seeding defaults if the signup hook ever missed (defensive upsert). */
export async function getSettings(db: Db, userId: string): Promise<UserSettings> {
  const existing = await db.query.userSettings.findFirst({
    where: eq(userSettings.userId, userId),
  });
  if (existing) return toDto(existing);

  const [created] = await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing()
    .returning();
  if (created) return toDto(created);

  const raced = await db.query.userSettings.findFirst({ where: eq(userSettings.userId, userId) });
  if (!raced) throw errors.internal('failed to initialize settings');
  return toDto(raced);
}

export async function updateSettings(
  db: Db,
  userId: string,
  patch: UserSettingsPatch,
): Promise<UserSettings> {
  await getSettings(db, userId); // ensure row exists
  const [updated] = await db
    .update(userSettings)
    .set(patch)
    .where(eq(userSettings.userId, userId))
    .returning();
  if (!updated) throw errors.internal('failed to update settings');
  return toDto(updated);
}
