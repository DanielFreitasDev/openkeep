import type { Attachment, DrawingBackground, DrawingData, DrawingStroke } from '@openkeep/shared';
import { LIMITS, newId } from '@openkeep/shared';
import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { ApiError } from './api.js';
import { attachmentFileUrl, fetchDrawingData } from './attachments-api.js';
import { inkBounds, inkBytes, PAPER_ROOM, renderDrawing } from './drawing.js';
import { doAgain, takeBack, type UndoOp } from './drawing-history.js';
import type { DrawingSize } from './drawing-view.js';
import { isInkKept } from './kept-ink.js';
import { enqueueDrawing, mediaRecord } from './media-outbox.js';
import { placeAttachment, selectImageStack } from './note-selectors.js';

/**
 * One of a note's drawings as it is being drawn (MATRIX DRAW-08): what is
 * stored, plus what only lives while the editor is open. It changes in place,
 * since the pointer's every move must not go through React.
 */
export interface DrawingPage {
  id: string;
  /** Of a new page: the attachment it goes right after on the note. */
  after?: string | undefined;
  width: number;
  height: number;
  /** Where the page ended as it was opened. */
  ownHeight: number;
  /** The paper that goes on under the ink, which depends on the window it is drawn in. */
  room: number;
  background: DrawingBackground;
  /** The photo under the ink: both, or neither on blank paper. */
  photoId: string | null;
  photo: HTMLImageElement | null;
  strokes: DrawingStroke[];
  undo: UndoOp[];
  redo: UndoOp[];
  /** A new page: no note has it yet. */
  fresh: boolean;
  /** Something was done to it since it was last saved. */
  changed: boolean;
  /** How many times it has been saved from here. */
  saves: number;
}

/**
 * The pages seen since the editor opened. As on Keep, each keeps its own undo
 * history while one turns the others.
 */
export const drawingPages = new Map<string, DrawingPage>();

/** The drawing editor's part of an address: a page nobody has drawn on yet. */
export const newPageAddress = ({ photo, after }: { photo?: string; after?: string } = {}) => ({
  // Named here, so that a reload finds the page again once it is on the note.
  drawing: newId(),
  blank: true,
  photo,
  after,
});

/** One of the note's drawings. */
export const pageAddress = (id: string | undefined) => ({
  drawing: id,
  blank: undefined,
  photo: undefined,
  after: undefined,
});

/** Whether an address has the drawing editor over its note. */
export const showsDrawing = ({ note, drawing }: { note?: string; drawing?: string }) =>
  // `new` alone is the installed app's shortcut, which makes a note first.
  note !== undefined && drawing !== undefined && drawing !== 'new';

const copy = (s: DrawingStroke): DrawingStroke => ({ ...s, points: [...s.points] });

export function newPage(
  id: string,
  { width, height }: DrawingSize,
  rest: Partial<Pick<DrawingPage, 'after' | 'background' | 'photoId' | 'photo'>> = {},
): DrawingPage {
  return {
    id,
    width,
    height,
    ownHeight: height,
    room: 0,
    background: 'none',
    photoId: null,
    photo: null,
    strokes: [],
    undo: [],
    redo: [],
    fresh: true,
    changed: false,
    saves: 0,
    ...rest,
  };
}

/**
 * A page over a photo has the photo's shape, but is no bigger than this on its
 * long side: the paper is painted again on every pan, and the two together are
 * what the note stores. The photo itself is never touched.
 */
const PHOTO_PAGE_MAX = 2048;

function loadPhoto({ id, updatedAt }: Attachment): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('the photo did not load'));
    image.src = attachmentFileUrl(id, updatedAt);
  });
}

/** A new page over one of the note's photos. */
export async function photoPage(id: string, photo: Attachment): Promise<DrawingPage> {
  const image = await loadPhoto(photo);
  const k = Math.min(1, PHOTO_PAGE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
  const side = (length: number) => Math.max(16, Math.round(length * k));
  const size = { width: side(image.naturalWidth), height: side(image.naturalHeight) };
  return newPage(id, size, { photoId: photo.id, photo: image });
}

/** The ink of a drawing: from here while it is still to be sent, else from the server. */
async function inkOf({ id, updatedAt }: Attachment): Promise<DrawingData> {
  const waiting = mediaRecord(id)?.drawing;
  if (waiting) return waiting;
  try {
    return await fetchDrawingData(id, updatedAt);
  } catch (err) {
    // A request that got lost is worth another try; a refusal is an answer.
    if (err instanceof ApiError || !onlineManager.isOnline()) throw err;
    return fetchDrawingData(id, updatedAt);
  }
}

/**
 * One of the note's drawings, as it was last left. It fails rather than come
 * back with something missing: what is saved of a page is what it holds.
 */
export async function storedPage(
  drawing: Attachment,
  attachments: Attachment[],
): Promise<DrawingPage> {
  const { width, height, background, strokes, photoAttachmentId } = await inkOf(drawing);
  const photo = attachments.find((a) => a.id === photoAttachmentId);
  return {
    ...newPage(drawing.id, { width, height }),
    background,
    // Without its photo, the ink is on blank paper.
    ...(photo ? { photoId: photo.id, photo: await loadPhoto(photo) } : {}),
    strokes: strokes.map(copy),
    fresh: false,
  };
}

/**
 * What is stored of a page. The paper that was added under the ink is cut back,
 * as on Keep: to where the page ended before, or a little under the ink.
 */
export function pageData(page: DrawingPage): DrawingData {
  const ink = page.photoId ? null : inkBounds(page.strokes);
  const inkEnd = ink ? Math.ceil(ink.bottom + page.width / 20) : 0;
  return {
    version: 1,
    width: page.width,
    height: Math.min(Math.max(page.ownHeight, inkEnd), page.height),
    background: page.background,
    strokes: page.strokes.map(copy),
    photoAttachmentId: page.photoId,
  };
}

/** A new page nobody has drawn on. A ruling alone is not a drawing, on Keep either. */
export const isBlank = (page: DrawingPage) =>
  page.fresh && page.undo.length === 0 && page.redo.length === 0;

/** How many pages are being made into the picture they are stored with. */
let underWay = 0;

/** Ink that is nowhere but in this window: on the paper, or on its way to the queue. */
export const hasUnsavedInk = () =>
  underWay > 0 || [...drawingPages.values()].some((page) => page.changed && !isBlank(page));

/**
 * Puts a page on its note, through the media queue: from then on it is safe,
 * whatever becomes of the connection. Asked again before it was done, the
 * later page is the one sent.
 */
export async function savePage(qc: QueryClient, noteId: string, page: DrawingPage): Promise<void> {
  if (!page.fresh && !page.changed) return;
  const { fresh } = page;
  page.fresh = false;
  page.changed = false;
  page.saves += 1;
  const turn = page.saves;
  const drawing = pageData(page);
  underWay += 1;
  try {
    const picture = await renderDrawing(drawing, page.photo, page.room);
    if (turn !== page.saves) return;
    const { blob, ext, mime, width, height } = picture;
    await enqueueDrawing(qc, {
      noteId,
      id: page.id,
      file: new File([blob], `drawing.${ext}`, { type: mime }),
      size: { width, height },
      drawing,
      after: page.after,
    });
  } catch (err) {
    if (turn !== page.saves) return;
    page.fresh = fresh;
    page.changed = true;
    throw err;
  } finally {
    underWay -= 1;
  }
}

/** Whether a drawing opens without a connection. */
export const inkIsHere = async (drawing: Attachment) =>
  mediaRecord(drawing.id) !== undefined || (await isInkKept(drawing));

/** One more step for the page's Undo. */
export function record(page: DrawingPage, op: UndoOp) {
  page.undo.push(op);
  page.redo.length = 0;
  page.changed = true;
}

/** Rules the paper, which is not one of the steps that can be undone. */
export function rulePage(page: DrawingPage, background: DrawingBackground) {
  page.background = background;
  page.changed = true;
}

/** Takes the last step back, or the last one taken back again. */
export function walkPage(page: DrawingPage, way: 'undo' | 'redo'): boolean {
  const op = page[way].pop();
  if (!op) return false;
  if (way === 'undo') takeBack(page.strokes, op);
  else doAgain(page.strokes, op);
  page[way === 'undo' ? 'redo' : 'undo'].push(op);
  page.changed = true;
  return true;
}

/** The window the page is drawn in is this high: Keep has most of one more under the ink. */
export function setWindow(page: DrawingPage, height: number) {
  page.room = height * PAPER_ROOM;
}

/**
 * Adds paper down to `bottom`. A page stops at ten times its width, as on Keep,
 * or at the longest one a note can hold; a photo is its own page.
 */
export function lengthen(page: DrawingPage, bottom: number): { grew: boolean; stopped: boolean } {
  if (page.photoId) return { grew: false, stopped: false };
  const most = Math.min(page.width * 10, LIMITS.drawingSideMax);
  const height = Math.min(Math.ceil(bottom), most);
  const grew = height > page.height;
  if (grew) page.height = height;
  return { grew, stopped: bottom > most };
}

/** Keep warns at 8 MB of ink and stops the ink tools at 9.5: the same shares of what fits here. */
const FULL_FROM = 0.9;
const NEARLY_FULL_FROM = (FULL_FROM * 8) / 9.5;

export type DrawingLoad = 'full' | 'near' | null;

/** How near a page is to what a note can hold of it. */
export function drawingLoad(strokes: readonly DrawingStroke[]): DrawingLoad {
  const share = Math.max(
    strokes.length / LIMITS.drawingStrokesMax,
    inkBytes(strokes) / LIMITS.drawingDataMaxBytes,
  );
  if (share >= FULL_FROM) return 'full';
  return share >= NEARLY_FULL_FROM ? 'near' : null;
}

/** The note's drawings as they stand on it, with a page it does not have yet where it will go. */
export function pageOrder(
  attachments: readonly Attachment[],
  { id, after, photoId }: Pick<DrawingPage, 'id' | 'after' | 'photoId'>,
): string[] {
  const page = { id, kind: 'drawing' as const, photoAttachmentId: photoId };
  const all = attachments.some((a) => a.id === id)
    ? attachments
    : placeAttachment<Pick<Attachment, keyof typeof page>>(attachments, page, after);
  return selectImageStack(all)
    .filter((a) => a.kind === 'drawing')
    .map((a) => a.id);
}
