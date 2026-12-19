import { randomBytes } from 'node:crypto';
import type { GoogleDocCopy } from '@openkeep/shared';
import {
  escapeAttr,
  escapeHtml,
  isBlankBody,
  NOTE_HTML_TAGS,
  parseNoteLinkHref,
} from '@openkeep/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import sanitizeHtml from 'sanitize-html';
import sharp from 'sharp';
import type { Db } from '../../db/client.js';
import { attachments } from '../../db/schema/attachments.js';
import { noteItems } from '../../db/schema/notes.js';
import type { Storage } from '../../lib/storage.js';
import { assertNoteAccess } from '../notes/access.js';
import type { GoogleDeps } from './connection.js';
import { withGoogleToken } from './connection.js';
import { DRIVE_UPLOAD_URL, googleFetch, googleUnavailable, toGoogleError } from './http.js';

/**
 * "Copy to Google Docs", measured on keep.google.com: the Doc is named after
 * the note's title and holds the note's images first, an empty line, the
 * title as a bold heading (so it lands in the Doc's outline), then the body.
 * Labels stay behind. A checklist keeps its ticks as ☐/☑ with the done items
 * struck through, since a Doc has no checkbox an import can set.
 *
 * The Doc is made by Drive itself: an HTML upload converted to a Google Doc
 * (`mimeType: application/vnd.google-apps.document`), which needs only the
 * `drive.file` scope. Images travel inside the HTML as data URIs — the Docs
 * API can only insert images from public URLs, and a note's pictures are not
 * public.
 */

export interface DocImage {
  mime: string;
  data: Buffer;
  /** Display size in CSS pixels, already fitted to the page. */
  width: number;
  height: number;
}

export interface DocItem {
  text: string;
  checked: boolean;
  indent: number;
}

export interface DocSource {
  appUrl: string;
  title: string;
  bodyHtml: string;
  /** The checklist, or null for a text note. */
  items: DocItem[] | null;
  images: DocImage[];
}

/** A Doc page is 6.5in of text at 96dpi: wider pictures are shown at that width. */
const PAGE_WIDTH_PX = 624;
/** Stored pixels per picture: enough for print, small enough for Drive's import limit. */
const MAX_IMAGE_PX = 1600;
/** Pictures past this many bytes (before base64) stay behind, so the import stays well under Drive's. */
const MAX_IMAGE_BYTES_TOTAL = 25 * 1024 * 1024;
/** A source picture bigger than this is not even read. */
const MAX_SOURCE_IMAGE_BYTES = 30 * 1024 * 1024;

const BODY_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...NOTE_HTML_TAGS],
  allowedAttributes: { a: ['href'], ol: ['start'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
};

/** The note body as Doc HTML: the stored vocabulary, with note-to-note links made absolute. */
function bodyForDoc(bodyHtml: string, appUrl: string): string {
  return sanitizeHtml(bodyHtml, {
    ...BODY_OPTIONS,
    transformTags: {
      a: (tagName, attribs) => {
        const noteId = attribs.href ? parseNoteLinkHref(attribs.href) : null;
        return {
          tagName,
          attribs: noteId ? { href: `${appUrl}/?note=${noteId}` } : attribs,
        };
      },
    },
  });
}

function checklistHtml(items: DocItem[]): string {
  return items
    .map((item) => {
      const indent = item.indent > 0 ? ` style="margin-left:${item.indent * 36}pt"` : '';
      const text = escapeHtml(item.text);
      return item.checked ? `<p${indent}>☑ <s>${text}</s></p>` : `<p${indent}>☐ ${text}</p>`;
    })
    .join('');
}

export function buildDocHtml(src: DocSource): string {
  const parts: string[] = [];
  for (const img of src.images) {
    const uri = `data:${img.mime};base64,${img.data.toString('base64')}`;
    parts.push(
      `<p><img src="${escapeAttr(uri)}" width="${img.width}" height="${img.height}" alt=""></p>`,
    );
  }
  if (src.images.length > 0) parts.push('<p><br></p>');
  const title = src.title.trim();
  if (title !== '') parts.push(`<h1><b>${escapeHtml(title)}</b></h1>`);
  // A mixed note (DECISIONS #72) copies its text, then its checklist.
  if (src.items === null || !isBlankBody(src.bodyHtml)) {
    parts.push(bodyForDoc(src.bodyHtml, src.appUrl));
  }
  if (src.items) parts.push(checklistHtml(src.items));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body>${parts.join('')}</body></html>`;
}

/** The Doc's name: the title, else the note's first line, else Google's own default. */
export function docName(title: string, text: string): string {
  const fromTitle = title.trim();
  if (fromTitle !== '') return fromTitle.slice(0, 200);
  const firstLine = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l !== '');
  return firstLine ? firstLine.slice(0, 200) : 'Untitled document';
}

/** Drive's multipart upload: JSON metadata, then the HTML it converts. */
export function multipartBody(
  metadata: Record<string, unknown>,
  html: string,
): { body: Buffer; contentType: string } {
  const boundary = `openkeep-${randomBytes(12).toString('hex')}`;
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n`,
    ),
    Buffer.from(html, 'utf8'),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

async function readStored(storage: Storage, key: string): Promise<Buffer | null> {
  const obj = await storage.open('attachments', key);
  if (!obj) return null;
  if (obj.size > MAX_SOURCE_IMAGE_BYTES) {
    obj.stream.destroy();
    return null;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of obj.stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/** The note's pictures and drawings, shrunk for the Doc; one that cannot be read is left out. */
async function loadImages(db: Db, storage: Storage, noteId: string): Promise<DocImage[]> {
  const rows = await db
    .select({ storageKey: attachments.storageKey })
    .from(attachments)
    .where(and(eq(attachments.noteId, noteId), inArray(attachments.kind, ['image', 'drawing'])))
    .orderBy(asc(attachments.createdAt), asc(attachments.id));
  const out: DocImage[] = [];
  let total = 0;
  for (const row of rows) {
    const source = await readStored(storage, row.storageKey).catch(() => null);
    if (!source) continue;
    try {
      // `failOn: 'none'`: phone JPEGs with a damaged tail still decode (LEARNING).
      const pipeline = sharp(source, { failOn: 'none', animated: false }).rotate().resize({
        width: MAX_IMAGE_PX,
        height: MAX_IMAGE_PX,
        fit: 'inside',
        withoutEnlargement: true,
      });
      const { hasAlpha } = await sharp(source, { failOn: 'none' }).metadata();
      const { data, info } = await (hasAlpha
        ? pipeline.png().toBuffer({ resolveWithObject: true })
        : pipeline.jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true }));
      if (total + data.length > MAX_IMAGE_BYTES_TOTAL) break;
      total += data.length;
      const scale = Math.min(1, PAGE_WIDTH_PX / info.width);
      out.push({
        mime: hasAlpha ? 'image/png' : 'image/jpeg',
        data,
        width: Math.round(info.width * scale),
        height: Math.round(info.height * scale),
      });
    } catch {
      // Not a picture sharp can read: the Doc goes without it.
    }
  }
  return out;
}

const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

export async function copyNoteToGoogleDocs(
  deps: GoogleDeps & { storage: Storage },
  userId: string,
  noteId: string,
): Promise<GoogleDocCopy> {
  const { db, config, storage } = deps;
  // Reading is enough: a viewer may copy what they can see. A protected note
  // answers 423 here unless this session unlocked it.
  const { note } = await assertNoteAccess(db, userId, noteId);
  const items =
    note.type === 'list'
      ? await db
          .select({ text: noteItems.text, checked: noteItems.checked, indent: noteItems.indent })
          .from(noteItems)
          .where(eq(noteItems.noteId, noteId))
          .orderBy(asc(noteItems.position), asc(noteItems.id))
      : null;
  const images = await loadImages(db, storage, noteId);
  const html = buildDocHtml({
    appUrl: config.APP_URL,
    title: note.title,
    bodyHtml: note.bodyHtml,
    items,
    images,
  });
  const name = docName(note.title, items ? items.map((i) => i.text).join('\n') : note.bodyText);
  const upload = multipartBody({ name, mimeType: 'application/vnd.google-apps.document' }, html);

  const res = await withGoogleToken(deps, userId, 'docs', (token) =>
    googleFetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': upload.contentType },
      body: upload.body,
    }),
  );
  if (!res.ok) throw await toGoogleError(res, 'Google Docs');
  const file = (await res.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof file?.id !== 'string' || !DRIVE_FILE_ID_RE.test(file.id)) {
    throw googleUnavailable('Google Drive did not say which Doc it created');
  }
  // Built here rather than taken from the response: the client opens this
  // URL, so it must be Google Docs and nothing else.
  return { documentId: file.id, url: `https://docs.google.com/document/d/${file.id}/edit` };
}
