import { type Client, createClient } from './api';
import { ClipError } from './errors';
import { buildNote, type ClipInput } from './note';
import { loadState, rememberLabel, type Settings } from './settings';
import { noteUrl, originPattern } from './url';

export interface SaveResult {
  noteId: string;
  /** Opens the note in the instance. */
  noteUrl: string;
  title: string;
  /** Set when the note was saved but the label could not be attached. */
  labelWarning: string | null;
  truncated: boolean;
}

export interface ClipDeps {
  loadState: typeof loadState;
  rememberLabel: typeof rememberLabel;
  hasPermission: (origin: string) => Promise<boolean>;
  createClient: (settings: Settings) => Client;
}

export const defaultDeps: ClipDeps = {
  loadState,
  rememberLabel,
  hasPermission: (origin) => chrome.permissions.contains({ origins: [originPattern(origin)] }),
  createClient: (settings) => createClient(settings),
};

/** Settings plus the proof that the browser still lets us reach the instance. */
export async function requireReady(deps: ClipDeps = defaultDeps): Promise<Settings> {
  const { settings } = await deps.loadState();
  if (!settings) {
    throw new ClipError(
      'not_configured',
      'OpenKeep is not set up yet. Open the extension options and enter your instance address and token.',
    );
  }
  if (!(await deps.hasPermission(settings.origin))) {
    throw new ClipError(
      'permission_missing',
      `The browser no longer lets this extension reach ${new URL(settings.origin).host}. Open the options and save them again to grant access.`,
    );
  }
  return settings;
}

/** Saves one clip as a note, attaching the label when one was chosen. */
export async function saveClip(
  input: ClipInput,
  labelId: string | null = null,
  deps: ClipDeps = defaultDeps,
): Promise<SaveResult> {
  const settings = await requireReady(deps);
  const client = deps.createClient(settings);
  const note = buildNote(input);
  const created = await client.createNote({ title: note.title, bodyHtml: note.bodyHtml });

  // The note exists from here on: a label that fails is a warning, not an
  // error, or the user would retry and save the page twice.
  let labelWarning: string | null = null;
  if (labelId) {
    try {
      await client.attachLabel(created.id, labelId);
    } catch (err) {
      const why = err instanceof Error ? err.message : 'unknown error';
      labelWarning = `The note was saved, but the label could not be added: ${why}`;
    }
  }
  await deps.rememberLabel(labelId).catch(() => undefined);

  return {
    noteId: created.id,
    noteUrl: noteUrl(settings.origin, created.id),
    title: note.title,
    labelWarning,
    truncated: note.truncated,
  };
}
