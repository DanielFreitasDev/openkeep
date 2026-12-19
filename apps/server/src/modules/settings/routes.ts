import { zStorageUsage, zUserSettings, zUserSettingsPatch } from '@openkeep/shared';
import type { App } from '../../app.js';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import type { Realtime } from '../../realtime/registry.js';
import { usedStorageBytes } from '../attachments/service.js';
import { getSettings, updateSettings } from './service.js';

export interface SettingsHooks {
  /** Runs after `aiEnabled` changed for an account, before the response. */
  onAiChange?: (userId: string, enabled: boolean) => Promise<void>;
}

export function registerSettingsRoutes(
  app: App,
  db: Db,
  realtime: Realtime,
  config: Config,
  hooks: SettingsHooks = {},
): void {
  /**
   * What this account is using, and against what. Readable through a PAT like
   * the rest of the account's own data — a client that can fill the disk is
   * entitled to know how full it is.
   */
  app.get(
    '/api/storage',
    {
      preHandler: [app.requireAuth],
      schema: { tags: ['settings'], response: { 200: zStorageUsage } },
    },
    async (req) => ({
      usedBytes: await usedStorageBytes(db, req.user.id),
      quotaBytes: config.storageQuotaBytes,
    }),
  );

  app.get(
    '/api/settings',
    {
      preHandler: [app.requireAuth],
      schema: {
        tags: ['settings'],
        response: { 200: zUserSettings },
      },
    },
    async (req) => getSettings(db, req.user.id),
  );

  app.patch(
    '/api/settings',
    {
      preHandler: [app.requireAuth],
      schema: {
        tags: ['settings'],
        body: zUserSettingsPatch,
        response: { 200: zUserSettings },
      },
    },
    async (req) => {
      const before =
        req.body.aiEnabled === undefined ? undefined : await getSettings(db, req.user.id);
      // Opting in names the provider's host; an instance with none has nothing to agree to.
      if (req.body.aiEnabled === true && config.ai === null) {
        throw new AppError(
          409,
          'ai_not_configured',
          'AI not configured',
          'This instance has no AI provider.',
        );
      }
      const settings = await updateSettings(db, req.user.id, req.body);
      if (before && before.aiEnabled !== settings.aiEnabled) {
        await hooks.onAiChange?.(req.user.id, settings.aiEnabled);
      }
      realtime.publishToUsers(
        [req.user.id],
        { type: 'settings.updated', payload: settings },
        req.headers['x-client-id'] as string | undefined,
      );
      return settings;
    },
  );
}
