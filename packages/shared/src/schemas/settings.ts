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
 * on the board, the band in a list note about indenting items, the band
 * about undo and redo that "Grab image text" brings up after inserting text,
 * and the snackbar in the drawing editor about the page growing downwards,
 * and the band atop an open text note about pinning.
 */
export const TIP_IDS = [
  'dark-theme-promo',
  'list-indent',
  'undo-redo',
  'drawing-space',
  'pin-notes',
] as const;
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
  /**
   * The interface language last used on this account (a BCP 47 tag the web app
   * ships). Mirrored by the client so the server writes mail in it; null = en.
   */
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .nullable(),
  viewMode: zViewMode,
  noteSort: zNoteSort,
  /** Sidebar shortcuts, in the order they were saved (newest last). */
  savedSearches: z.array(zSavedSearch).max(LIMITS.savedSearchesPerUserMax),
  /** OpenKeep-only features in the UI (off = the Keep experience as is). */
  openkeepExtras: z.boolean(),
  /**
   * Allow this account's browser to send crash reports to the instance's
   * error-reporting endpoint. Only matters when the instance has one
   * (`InstanceMeta.errorReporting`); on by default, switch off to opt out.
   */
  errorReports: z.boolean(),
  /** The one-time tips already dismissed on this account (the whole list on write). */
  dismissedTips: z.array(zTipId).max(TIP_IDS.length),
  /**
   * The account agreed to send note text to the instance's AI provider. Off by
   * default; nothing reaches a provider for this account while it is off.
   */
  aiEnabled: z.boolean(),
  /**
   * Accessibility: reflow notes below 440px instead of keeping Keep's fixed
   * 440px page that scrolls sideways (WCAG 1.4.10). Independent of the extras.
   */
  reflowNarrow: z.boolean(),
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
  /**
   * The operator pointed this instance at an error-reporting endpoint
   * (`ERROR_REPORTING_DSN`). Off means the browser never reports anything.
   */
  errorReporting: z.boolean(),
});
export type InstanceMeta = z.infer<typeof zInstanceMeta>;

/**
 * An error the browser caught, as it reports it to the instance. Free text
 * only (no URL with a query, no page content): the client scrubs it before
 * sending and the server scrubs it again before forwarding.
 */
export const zClientErrorReport = z.object({
  name: z.string().max(100).optional(),
  message: z.string().max(2000),
  stack: z.string().max(20_000).optional(),
  /** The page the error happened on; reduced to a route shape on arrival. */
  route: z.string().max(500).optional(),
  /** Which handler caught it: `error`, `unhandledrejection` or `react`. */
  kind: z.string().max(40).optional(),
});
export type ClientErrorReport = z.infer<typeof zClientErrorReport>;
