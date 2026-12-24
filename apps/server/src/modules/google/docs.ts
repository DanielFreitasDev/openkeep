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
 * Several notes make one Doc, two empty lines apart. Labels stay behind. A
 * checklist keeps its ticks as ☐/☑ with the done items struck through, since a
 * Doc has no checkbox an import can set.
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
  width: number;
  height: number;
}

export interface DocItem {
  text: string;
  checked: boolean;
  indent: number;
}

export interface DocNote {
  title: string;
  bodyHtml: string;
  /** The checklist, or null for a text note. */
  items: DocItem[] | null;
  images: DocImage[];
}

/** How wide Keep shows a note's only picture in the Doc, and each of several. */
const PICTURE_WIDTH_PX = 600;
const PICTURES_WIDTH_PX = 300;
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

function noteHtml(note: DocNote, appUrl: string): string {
  const parts: string[] = [];
  if (note.images.length > 0) {
    // One paragraph: two pictures of 300px side by side, as many rows as it takes.
    const widest = note.images.length > 1 ? PICTURES_WIDTH_PX : PICTURE_WIDTH_PX;
    const pictures = note.images.map(({ mime, data, width, height }) => {
      const scale = Math.min(1, widest / width);
      const uri = `data:${mime};base64,${data.toString('base64')}`;
      return `<img src="${escapeAttr(uri)}" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" alt="">`;
    });
    parts.push(`<p>${pictures.join('')}</p><p><br></p>`);
  }
  const title = note.title.trim();
  if (title !== '') parts.push(`<h1><b>${escapeHtml(title)}</b></h1>`);
  // A mixed note (DECISIONS #72) copies its text, then its checklist.
  if (note.items === null || !isBlankBody(note.bodyHtml)) {
    parts.push(bodyForDoc(note.bodyHtml, appUrl));
  }
  if (note.items) parts.push(checklistHtml(note.items));
  return parts.join('');
}

export function buildDocHtml(name: string, notes: DocNote[], appUrl: string): string {
  const body = notes.map((n) => noteHtml(n, appUrl)).join('<br><br>');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(name)}</title></head><body>${body}</body></html>`;
}

/** The Doc's name: the title of its one note, or `fallback` when it has none or there are several. */
export function docName(notes: { title: string }[], fallback = 'OpenKeep Document'): string {
  const [only, ...others] = notes;
  const title = others.length === 0 ? (only?.title.trim() ?? '') : '';
  return (title || fallback).slice(0, 200);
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

/**
 * A note's pictures and drawings, shrunk for the Doc; one that cannot be read
 * is left out, and so are those past `room` bytes.
 */
async function loadImages(
  db: Db,
  storage: Storage,
  noteId: string,
  room: number,
): Promise<DocImage[]> {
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
      if (total + data.length > room) break;
      total += data.length;
      out.push({
        mime: hasAlpha ? 'image/png' : 'image/jpeg',
        data,
        width: info.width,
        height: info.height,
      });
    } catch {
      // Not a picture sharp can read: the Doc goes without it.
    }
  }
  return out;
}

const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

export async function copyNotesToGoogleDocs(
  deps: GoogleDeps & { storage: Storage },
  userId: string,
  noteIds: string[],
  fallbackName?: string,
): Promise<GoogleDocCopy> {
  const { db, config, storage } = deps;
  // Reading is enough: a viewer may copy what they can see. A protected note
  // answers 423 here unless this session unlocked it. One that may not be read
  // stops the lot, before any picture is.
  const readable = [];
  for (const id of new Set(noteIds)) {
    readable.push((await assertNoteAccess(db, userId, id)).note);
  }
  const notes: DocNote[] = [];
  let room = MAX_IMAGE_BYTES_TOTAL;
  for (const { id, type, title, bodyHtml } of readable) {
    const items =
      type === 'list'
        ? await db
            .select({ text: noteItems.text, checked: noteItems.checked, indent: noteItems.indent })
            .from(noteItems)
            .where(eq(noteItems.noteId, id))
            .orderBy(asc(noteItems.position), asc(noteItems.id))
        : null;
    const images = await loadImages(db, storage, id, room);
    for (const { data } of images) room -= data.length;
    notes.push({ title, bodyHtml, items, images });
  }
  const name = docName(notes, fallbackName);
  const html = buildDocHtml(name, notes, config.APP_URL);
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
