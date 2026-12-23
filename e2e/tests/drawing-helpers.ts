import type { BrowserContext, Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

export const CANVAS = 'canvas[aria-label="Drawing"]';

/** One stroke through the middle of the canvas; `dx` shifts it sideways. */
export async function drawStroke(page: Page, dx = 0, dy = 0) {
  const box = await page.locator(CANVAS).boundingBox();
  if (!box) throw new Error('canvas not laid out');
  const cx = box.x + box.width / 2 + dx;
  const cy = box.y + box.height / 2 + dy;
  await page.mouse.move(cx - 120, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 40, { steps: 15 });
  await page.mouse.up();
}

/**
 * A stroke at the pace of a hand: `step` px every `pause` ms at the most. The
 * ink trails the pointer, so corners taken in no time at all are cut.
 */
export async function drawPath(
  page: Page,
  corners: [number, number][],
  { step = 8, pause = 8 }: { step?: number; pause?: number } = {},
) {
  const [start = [0, 0], ...rest] = corners;
  await page.mouse.move(...start);
  await page.mouse.down();
  let [x, y] = start;
  for (const [toX, toY] of rest) {
    const steps = Math.max(1, Math.round(Math.hypot(toX - x, toY - y) / step));
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(x + ((toX - x) * i) / steps, y + ((toY - y) * i) / steps);
      if (pause) await page.waitForTimeout(pause);
    }
    [x, y] = [toX, toY];
  }
  await page.mouse.up();
}

/** The colours of a column of the page's finished ink, from `top` down (DPR 1). */
export async function inkColumn(page: Page, x: number, top: number, height = 1) {
  return page.locator(`canvas:not([aria-label])`).evaluate(
    (canvas, [left, first, rows]) => {
      const surface = canvas as unknown as {
        getBoundingClientRect(): { left: number; top: number };
        getContext(kind: '2d'): {
          getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
        };
      };
      const box = surface.getBoundingClientRect();
      const { data } = surface
        .getContext('2d')
        .getImageData(left - box.left, first - box.top, 1, rows);
      return Array.from({ length: rows }, (_, i) => [
        data[i * 4],
        data[i * 4 + 1],
        data[i * 4 + 2],
      ]);
    },
    [x, top, height] as const,
  );
}

/** A button by its exact accessible name. */
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The attachment id inside an `<img src="/api/attachments/<id>/…">`. */
export async function attachmentId(img: Locator): Promise<string> {
  const src = (await img.getAttribute('src')) ?? '';
  const id = /\/api\/attachments\/([0-9a-f-]{36})/.exec(src)?.[1];
  if (!id) throw new Error(`no attachment id in ${src}`);
  return id;
}

/** The stored vector data of a saved drawing. */
export async function savedDrawing(context: BrowserContext, id: string) {
  const res = await context.request.get(`/api/attachments/${id}/drawing`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as {
    width: number;
    height: number;
    background: string;
    strokes: {
      tool: string;
      color: string;
      size: number;
      points: number[];
      widths?: number[];
    }[];
    photoAttachmentId: string | null;
  };
}

/** Upload a picture through the editor's "Add image". */
export async function addPicture(page: Page, dialog: Locator, buffer: Buffer, name = 'p.png') {
  const before = await dialog.locator('img[src*="/api/attachments/"]').count();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Add image' }).click();
  await (await chooser).setFiles({ name, mimeType: 'image/png', buffer });
  await expect(dialog.locator('img[src*="/api/attachments/"]')).toHaveCount(before + 1);
}

/** Round to whole pixels so a box can be compared with a measured one. */
export const px = (n: number | undefined) => Math.round(n ?? Number.NaN);
