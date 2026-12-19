import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';

export const zTimeHHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM (24h)');

/**
 * A search kept as a sidebar shortcut. The query language already spells every
 * filter the search screen offers — `label:`, `color:`, `has:`, `is:`, dates —
 * so a saved search is a name plus the same string the box holds, and the tile
 * filters are folded into it when saving. The one exception is the People
 * filter: a collaborator is a user id, which no operator can express.
 */
export const zSavedSearch = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(LIMITS.savedSearchNameMax),
  q: z.string().max(LIMITS.searchQueryMax),
  collaborator: z.string().max(64).optional(),
});

export const zViewMode = z.enum(['grid', 'list']);

/**
 * How the note grids order themselves. `manual` is the fractional position —
 * the only order the user can drag — and stays the default; the others are
 * client-side views over the same corpus and never touch a position.
 */
export const zNoteSort = z.enum(['manual', 'edited', 'created', 'title']);

/**
 * Keep's one-time tips, each shown until it is dismissed: the dark-theme card
 * on the board, the band in a list note about indenting items, and the band
 * about undo and redo that "Grab image text" brings up after inserting text.
 */
export const TIP_IDS = ['dark-theme-promo', 'list-indent', 'undo-redo'] as const;
export const zTipId = z.enum(TIP_IDS);

/** Keep's Settings dialog + reminder defaults + roaming view mode. */
export const zUserSettings = z.object({
  addItemsToBottom: z.boolean(),
  moveCheckedToBottom: z.boolean(),
  richLinkPreviews: z.boolean(),
  sharingEnabled: z.boolean(),
  reminderMorning: zTimeHHMM,
  reminderAfternoon: zTimeHHMM,
  reminderEvening: zTimeHHMM,
  timezone: z.string().nullable(),
  viewMode: zViewMode,
  noteSort: zNoteSort,
  /** Sidebar shortcuts, in the order they were saved (newest last). */
  savedSearches: z.array(zSavedSearch).max(LIMITS.savedSearchesPerUserMax),
  /** OpenKeep-only features in the UI (off = the Keep experience as is). */
  openkeepExtras: z.boolean(),
  /** The one-time tips already dismissed on this account (the whole list on write). */
  dismissedTips: z.array(zTipId).max(TIP_IDS.length),
  /**
   * The account agreed to send note text to the instance's AI provider. Off by
   * default; nothing reaches a provider for this account while it is off.
   */
  aiEnabled: z.boolean(),
});

export const zUserSettingsPatch = zUserSettings.partial();

export type SavedSearch = z.infer<typeof zSavedSearch>;
export type NoteSort = z.infer<typeof zNoteSort>;
export type UserSettings = z.infer<typeof zUserSettings>;
export type UserSettingsPatch = z.infer<typeof zUserSettingsPatch>;
export type TipId = z.infer<typeof zTipId>;

/** Public instance metadata for the login page, plus instance-wide policy the UI states out loud. */
export const zInstanceMeta = z.object({
  oauth: z.object({
    google: z.boolean(),
    github: z.boolean(),
    /** The OIDC provider's button label ("Continue with <label>"); null when none is configured. */
    oidc: z.string().nullable(),
  }),
  passwordReset: z.boolean(),
  /** Off when the instance takes new accounts only through an identity provider. */
  passwordSignupEnabled: z.boolean(),
  /** How long trashed notes survive before the hourly purge takes them. */
  trashRetentionDays: z.number().int().positive(),
  /** Off hides the sign-up form; the instance is closed to new accounts. */
  signupEnabled: z.boolean(),
  /**
   * The engines this instance runs for reading media (instance configuration):
   * OCR of images ("Grab image text", search inside pictures) and audio
   * transcription. Off means the feature is not offered at all.
   */
  media: z.object({ ocr: z.boolean(), transcription: z.boolean() }),
});
export type InstanceMeta = z.infer<typeof zInstanceMeta>;
