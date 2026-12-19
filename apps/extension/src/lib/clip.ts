import { type Client, createClient } from './api';
import { ClipError } from './errors';
import { type ImageBytes, ImageUnavailable } from './image';
import { buildBlankNote, buildNote, type ClipInput } from './note';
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

/** The note exists from here on: a label that fails is a warning, not an error. */
async function finish(
  settings: Settings,
  client: Client,
  created: { id: string },
  note: { title: string; truncated: boolean },
  labelId: string | null,
  deps: ClipDeps,
): Promise<SaveResult> {
  // A failed label must not make the user retry and save the page twice.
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
  return finish(settings, client, created, note, labelId, deps);
}

/** "New blank note": what the person typed, with no page behind it. */
export async function saveBlankNote(
  input: { title: string; text: string },
  labelId: string | null = null,
  deps: ClipDeps = defaultDeps,
): Promise<SaveResult> {
  const note = buildBlankNote(input);
  // Never an empty note on the board: the popup checks too, this is the backstop.
  if (note.title === '' && note.bodyHtml === '') {
    throw new ClipError('invalid_note', 'Write a title or some text first.');
  }
  const settings = await requireReady(deps);
  const client = deps.createClient(settings);
  const created = await client.createNote({ title: note.title, bodyHtml: note.bodyHtml });
  return finish(settings, client, created, note, labelId, deps);
}

export interface ImageSaveResult extends SaveResult {
  /** True when the picture itself is attached to the note. */
  imageAttached: boolean;
  /** Set when the picture is not attached: why, in words fit for the page notice. */
  imageWarning: string | null;
}

/**
 * Saves the page (title and link, like a selection clip) as a note and
 * uploads the image as its attachment. When the bytes cannot be had, or the
 * upload is refused, the note is still saved, with the image's address as a
 * link when the bytes were the problem, and `imageWarning` says what happened.
 */
export async function saveImageClip(
  input: ClipInput & { imageUrl: string },
  getImage: () => Promise<ImageBytes>,
  deps: ClipDeps = defaultDeps,
): Promise<ImageSaveResult> {
  const settings = await requireReady(deps);
  const client = deps.createClient(settings);

  let image: ImageBytes | null = null;
  let imageWarning: string | null = null;
  try {
    image = await getImage();
  } catch (err) {
    const why = err instanceof ImageUnavailable ? err.message : 'it could not be read';
    imageWarning = `The image itself could not be saved (${why}), so the note links to it instead.`;
  }

  // The link is only needed when the picture is not going to be attached.
  const note = buildNote(image ? { ...input, imageUrl: '' } : input);
  const created = await client.createNote({ title: note.title, bodyHtml: note.bodyHtml });

  if (image) {
    try {
      await client.uploadImage(created.id, image);
    } catch (err) {
      const why = err instanceof Error ? err.message : 'unknown error';
      imageWarning = `The note was saved, but the image could not be attached: ${why}`;
    }
  }
  const result = await finish(settings, client, created, note, null, deps);
  return { ...result, imageAttached: image !== null && imageWarning === null, imageWarning };
}
