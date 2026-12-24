// @vitest-environment happy-dom
import type { Attachment, DrawingData, DrawingStroke } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api.js';
import type { DrawingRender } from './drawing.js';
import {
  type DrawingPage,
  drawingLoad,
  drawingPages,
  hasUnsavedInk,
  isBlank,
  lengthen,
  newPage,
  pageData,
  pageOrder,
  record,
  rulePage,
  savePage,
  setWindow,
  storedPage,
  walkPage,
} from './drawing-pages.js';

const { renderDrawing, enqueueDrawing, mediaRecord, fetchDrawingData } = vi.hoisted(() => ({
  renderDrawing: vi.fn(),
  enqueueDrawing: vi.fn(),
  mediaRecord: vi.fn(),
  fetchDrawingData: vi.fn(),
}));
vi.mock('./drawing.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  renderDrawing,
}));
vi.mock('./media-outbox.js', () => ({ enqueueDrawing, mediaRecord }));
vi.mock('./attachments-api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchDrawingData,
}));

const stroke = (...points: number[]): DrawingStroke => ({
  tool: 'pen',
  color: '#000000',
  size: 4,
  points,
});
const draw = (page: DrawingPage, ...points: number[]) => {
  const drawn = stroke(...points);
  page.strokes.push(drawn);
  record(page, { kind: 'add', stroke: drawn });
};
const attachment = (id: string, kind: Attachment['kind'], over: string | null = null) =>
  ({ id, kind, photoAttachmentId: over, updatedAt: '2026-12-23T00:00:00.000Z' }) as Attachment;
const picture = (): DrawingRender => ({
  blob: new Blob(['png']),
  mime: 'image/png',
  ext: 'png',
  width: 800,
  height: 600,
});
const qc = {} as QueryClient;
/** Lets whatever waits on an answered promise run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  renderDrawing.mockResolvedValue(picture());
  enqueueDrawing.mockResolvedValue(undefined);
});
afterEach(() => {
  drawingPages.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** A page of the drawing editor (MATRIX DRAW-08). */
describe('a page being drawn', () => {
  it('is blank until something is drawn, and a ruling is not a drawing', () => {
    const page = newPage('p', { width: 800, height: 600 });
    expect(isBlank(page)).toBe(true);
    rulePage(page, 'squares');
    expect(isBlank(page)).toBe(true);
    draw(page, 10, 10);
    expect(isBlank(page)).toBe(false);
    // Drawn on and emptied, it stays: Keep keeps it too.
    walkPage(page, 'undo');
    expect(page.strokes).toEqual([]);
    expect(isBlank(page)).toBe(false);
  });

  it('holds unsaved ink until it is saved', async () => {
    const page = newPage('p', { width: 800, height: 600 });
    drawingPages.set(page.id, page);
    rulePage(page, 'dots');
    expect(hasUnsavedInk()).toBe(false);
    draw(page, 10, 10);
    expect(hasUnsavedInk()).toBe(true);
    const saving = savePage(qc, 'n', page);
    // Its picture is still being made: nowhere but in this window.
    expect(hasUnsavedInk()).toBe(true);
    await saving;
    expect(hasUnsavedInk()).toBe(false);
  });

  it('grows under the ink, to ten times its width or the longest a note can hold', () => {
    const page = newPage('p', { width: 100, height: 300 });
    expect(lengthen(page, 200)).toEqual({ grew: false, stopped: false });
    expect(lengthen(page, 420.2)).toEqual({ grew: true, stopped: false });
    expect(page.height).toBe(421);
    expect(lengthen(page, 5000)).toEqual({ grew: true, stopped: true });
    expect(page.height).toBe(1000);
    expect(lengthen(page, 5000)).toEqual({ grew: false, stopped: true });

    const wide = newPage('w', { width: 4000, height: 300 });
    lengthen(wide, 50_000);
    expect(wide.height).toBe(LIMITS.drawingSideMax);
  });

  it('over a photo it keeps the photo’s shape', () => {
    const page = newPage('p', { width: 100, height: 300 }, { photoId: 'photo' });
    expect(lengthen(page, 5000)).toEqual({ grew: false, stopped: false });
    draw(page, 10, 290);
    expect(pageData(page)).toMatchObject({ height: 300, photoAttachmentId: 'photo' });
  });

  it('is stored without the paper that was added, but for a little under the ink', () => {
    const page = newPage('p', { width: 800, height: 600 });
    lengthen(page, 2000);
    expect(pageData(page).height).toBe(600);
    draw(page, 10, 900);
    // The ink ends at 902, and a twentieth of the width goes under it.
    expect(pageData(page).height).toBe(942);
    draw(page, 10, 1990);
    expect(pageData(page).height).toBe(2000);
  });

  it('is stored as it was then, whatever is done to it next', () => {
    const page = newPage('p', { width: 800, height: 600 });
    draw(page, 10, 10);
    const data = pageData(page);
    page.strokes[0]?.points.push(20, 20);
    draw(page, 30, 30);
    expect(data.strokes).toEqual([stroke(10, 10)]);
  });

  it('says when it is nearly full, by its strokes or by its bytes', () => {
    const dots = (n: number) => Array.from({ length: n }, () => stroke(1, 1));
    expect(drawingLoad(dots(LIMITS.drawingStrokesMax * 0.7))).toBeNull();
    expect(drawingLoad(dots(LIMITS.drawingStrokesMax * 0.8))).toBe('near');
    expect(drawingLoad(dots(LIMITS.drawingStrokesMax * 0.9))).toBe('full');
    const heavy = { toJSON: () => 'x'.repeat(LIMITS.drawingDataMaxBytes * 0.95) };
    expect(drawingLoad([heavy as unknown as DrawingStroke])).toBe('full');
  });
});

describe('the order of a note’s pages', () => {
  const note = [
    attachment('d1', 'drawing'),
    attachment('photo', 'image'),
    attachment('d2', 'drawing'),
    attachment('inked', 'drawing', 'photo'),
  ];

  it('is the one they have on the note, a drawing over a photo in the photo’s place', () => {
    expect(pageOrder(note, { id: 'd1', photoId: null })).toEqual(['d1', 'inked', 'd2']);
  });

  it('puts a new page right after the one it was opened from', () => {
    expect(pageOrder(note, { id: 'new', after: 'd1', photoId: null })).toEqual([
      'd1',
      'new',
      'inked',
      'd2',
    ]);
    // From a page over a photo it is named after the photo, which stands there.
    expect(pageOrder(note, { id: 'new', after: 'photo', photoId: null })).toEqual([
      'd1',
      'inked',
      'new',
      'd2',
    ]);
    expect(pageOrder(note, { id: 'new', photoId: null })).toEqual(['d1', 'inked', 'd2', 'new']);
  });

  it('puts a new page over a photo where the photo is', () => {
    const plain = note.filter((a) => a.id !== 'inked');
    expect(pageOrder(plain, { id: 'new', photoId: 'photo' })).toEqual(['d1', 'new', 'd2']);
  });
});

describe('saving a page', () => {
  it('sends it with its picture, and not again until something changes', async () => {
    const page = newPage('p', { width: 800, height: 600 }, { after: 'd1' });
    setWindow(page, 500);
    draw(page, 10, 10);
    await savePage(qc, 'n', page);
    expect(renderDrawing).toHaveBeenCalledWith(pageData(page), null, 400);
    expect(enqueueDrawing).toHaveBeenCalledTimes(1);
    const [, sent] = enqueueDrawing.mock.calls[0] ?? [];
    expect(sent).toMatchObject({
      noteId: 'n',
      id: 'p',
      after: 'd1',
      size: { width: 800, height: 600 },
      drawing: { strokes: [stroke(10, 10)] },
    });
    expect(sent.file.name).toBe('drawing.png');

    await savePage(qc, 'n', page);
    expect(enqueueDrawing).toHaveBeenCalledTimes(1);
    draw(page, 20, 20);
    await savePage(qc, 'n', page);
    expect(enqueueDrawing).toHaveBeenCalledTimes(2);
  });

  it('asked again before its picture is done, sends only the later page', async () => {
    let done = (_: DrawingRender) => {};
    renderDrawing.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
    const page = newPage('p', { width: 800, height: 600 });
    draw(page, 10, 10);
    const first = savePage(qc, 'n', page);
    draw(page, 20, 20);
    await savePage(qc, 'n', page);
    done(picture());
    await first;
    expect(enqueueDrawing).toHaveBeenCalledTimes(1);
    expect(enqueueDrawing.mock.calls[0]?.[1].drawing.strokes).toHaveLength(2);
  });

  it('that could not be made into a picture is still to be saved', async () => {
    renderDrawing.mockRejectedValueOnce(new Error('no memory'));
    const page = newPage('p', { width: 800, height: 600 });
    draw(page, 10, 10);
    await expect(savePage(qc, 'n', page)).rejects.toThrow('no memory');
    expect(page).toMatchObject({ fresh: true, changed: true });
    await savePage(qc, 'n', page);
    expect(enqueueDrawing).toHaveBeenCalledTimes(1);
  });
});

describe('opening a stored page', () => {
  const data = (over: Partial<DrawingData> = {}): DrawingData => ({
    version: 1,
    width: 800,
    height: 600,
    background: 'dots',
    strokes: [stroke(10, 10)],
    photoAttachmentId: null,
    ...over,
  });
  const drawing = attachment('d', 'drawing');
  const photos = (loads: boolean) =>
    vi.stubGlobal(
      'Image',
      class {
        onload = () => {};
        onerror = () => {};
        set src(_: string) {
          queueMicrotask(() => (loads ? this.onload() : this.onerror()));
        }
      },
    );

  it('takes the ink that is still to be sent over the server’s', async () => {
    mediaRecord.mockReturnValueOnce({ drawing: data({ strokes: [] }) });
    const page = await storedPage(drawing, [drawing]);
    expect(page).toMatchObject({ id: 'd', fresh: false, background: 'dots', strokes: [] });
    expect(fetchDrawingData).not.toHaveBeenCalled();
  });

  it('asks again when the request got lost, and takes a refusal as an answer', async () => {
    fetchDrawingData.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchDrawingData.mockResolvedValueOnce(data());
    expect((await storedPage(drawing, [drawing])).strokes).toHaveLength(1);

    const refusal = new ApiError({ type: '', title: 'gone', status: 404, code: 'not_found' });
    fetchDrawingData.mockRejectedValueOnce(refusal);
    await expect(storedPage(drawing, [drawing])).rejects.toBe(refusal);
    expect(fetchDrawingData).toHaveBeenCalledTimes(3);
  });

  it('fails rather than open without the photo it was made over', async () => {
    fetchDrawingData.mockResolvedValue(data({ photoAttachmentId: 'photo' }));
    const photo = attachment('photo', 'image');
    photos(false);
    await expect(storedPage(drawing, [photo, drawing])).rejects.toThrow('photo');
    photos(true);
    expect(await storedPage(drawing, [photo, drawing])).toMatchObject({ photoId: 'photo' });
    // Off the note, the photo is gone for good: the ink is on blank paper.
    expect(await storedPage(drawing, [drawing])).toMatchObject({ photoId: null, photo: null });
    await settle();
  });
});
