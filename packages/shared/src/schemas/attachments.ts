import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';
import { zId } from './common.js';

export const zAttachmentKind = z.enum(['image', 'audio', 'drawing', 'file']);

/**
 * Where reading the words out of an attachment stands — the text an image
 * holds (OCR) or what a recording says (its transcript). `removed` is a
 * transcript somebody took away on purpose, so the background pass must not
 * bring it back on its own.
 */
export const ATTACHMENT_TEXT_STATUSES = ['pending', 'done', 'failed', 'removed'] as const;
export const zAttachmentTextStatus = z.enum(ATTACHMENT_TEXT_STATUSES);
export type AttachmentTextStatus = z.infer<typeof zAttachmentTextStatus>;

export const zAttachment = z.object({
  id: zId,
  kind: zAttachmentKind,
  mime: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** The name a `kind='file'` attachment is shown and downloaded under; null otherwise. */
  filename: z.string().nullable(),
  hasThumb: z.boolean(),
  createdAt: z.iso.datetime(),
  /** Bumped when a drawing is re-saved — clients cache-bust file/thumb URLs with it. */
  updatedAt: z.iso.datetime(),
  /**
   * For a drawing made over a photo: the image attachment it uses as its
   * background. That image is not shown on its own — this render already
   * contains it — but it stays on the note so the drawing remains editable.
   */
  photoAttachmentId: zId.nullable(),
  /**
   * The words in the attachment: the text found in an image, or the
   * transcript of a recording — one line per line read. Null until it has
   * been read (or when this instance has no engine for the kind).
   */
  text: z.string().nullable(),
  /** Null when nothing has been attempted yet. */
  textStatus: zAttachmentTextStatus.nullable(),
});
export type Attachment = z.infer<typeof zAttachment>;

/** "Grab image text": the words of every image on the note, in display order. */
export const zImageTextResult = z.object({
  images: z.array(z.object({ attachmentId: zId, text: z.string() })),
});
export type ImageTextResult = z.infer<typeof zImageTextResult>;

/** Keep drawing toolbar tools (the eraser removes strokes, it is not stored). */
export const zDrawingTool = z.enum(['pen', 'marker', 'highlighter']);
export type DrawingTool = z.infer<typeof zDrawingTool>;

export const zDrawingBackground = z.enum(['none', 'squares', 'dots', 'rules']);
export type DrawingBackground = z.infer<typeof zDrawingBackground>;

export const zDrawingStroke = z
  .object({
    tool: zDrawingTool,
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    /** Stroke width in canvas px; for a stroke with `widths`, their average. */
    size: z.number().min(0.5).max(200),
    /** Flat [x0, y0, x1, y1, …] in canvas coordinates. */
    points: z
      .array(z.number())
      .min(2)
      .max(LIMITS.drawingPointsPerStrokeMax * 2)
      .refine((p) => p.length % 2 === 0, 'points must be x,y pairs'),
    /**
     * Width at each point, for a pen whose line swells with its speed. Absent
     * on an even stroke, and on every one drawn before the pen learned to.
     */
    widths: z.array(z.number().min(0).max(200)).max(LIMITS.drawingPointsPerStrokeMax).optional(),
  })
  .refine((s) => !s.widths || s.widths.length * 2 === s.points.length, {
    message: 'widths must have one entry per point',
    path: ['widths'],
  });
export type DrawingStroke = z.infer<typeof zDrawingStroke>;

/** The editable vector form of a drawing; the image is its rendered export. */
export const zDrawingData = z.object({
  version: z.literal(1),
  width: z.number().int().min(16).max(LIMITS.drawingSideMax),
  height: z.number().int().min(16).max(LIMITS.drawingSideMax),
  background: zDrawingBackground,
  strokes: z.array(zDrawingStroke).max(LIMITS.drawingStrokesMax),
  /**
   * An image attachment of the same note, drawn under the ink; the page then
   * takes its proportions. Absent on the plain-paper drawings that came first,
   * which is why it is optional rather than a second `version`.
   */
  photoAttachmentId: zId.nullish(),
});
export type DrawingData = z.infer<typeof zDrawingData>;

export const zLinkPreview = z.object({
  url: z.string(),
  status: z.enum(['pending', 'ok', 'failed', 'disabled']),
  title: z.string().nullable(),
  description: z.string().nullable(),
  siteName: z.string().nullable(),
  faviconUrl: z.string().nullable(),
  imageUrl: z.string().nullable(),
});
export type LinkPreview = z.infer<typeof zLinkPreview>;

/** First N http(s) URLs from plain text (client + server share the rule). */
export function extractUrls(text: string, max = 3): string[] {
  const found = text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? [];
  const unique: string[] = [];
  for (const raw of found) {
    const cleaned = raw.replace(/[.,;:!?]+$/, '');
    if (!unique.includes(cleaned)) unique.push(cleaned);
    if (unique.length >= max) break;
  }
  return unique;
}
