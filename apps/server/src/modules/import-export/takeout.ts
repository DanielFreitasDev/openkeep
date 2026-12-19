import { createHash } from 'node:crypto';
import type { NoteColor } from '@openkeep/shared';
import { LIMITS, TAKEOUT_COLOR_MAP } from '@openkeep/shared';
import { sanitizeItemHtml } from '../../lib/sanitize.js';
import { normalizeUrl } from '../link-preview/service.js';

/**
 * One entry of a note's `annotations`. Keep records the page it fetched for a
 * link (`WEBLINK`): its title and description, and — in some exports — a
 * picture. The image's key is not documented anywhere, so the usual spellings
 * are all read.
 */
export interface TakeoutAnnotation {
  source?: string;
  url?: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  image?: string | { url?: string };
  thumbnailUrl?: string;
}

/** What Keep knew about one link, cleaned and ready for the preview cache. */
export interface ParsedLinkAnnotation {
  /** Normalized the way the preview cache keys it. */
  url: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
}

/** A person the note was shared with in Keep (never the owner). */
export interface ParsedSharee {
  /** Lowercased and trimmed. */
  email: string;
  /** Takeout's own `type` ("USER"), or null. */
  type: string | null;
}

/** Google Takeout Keep JSON note (documented community schema). */
export interface TakeoutNote {
  title?: string;
  textContent?: string;
  textContentHtml?: string;
  listContent?: { text?: string; textHtml?: string; isChecked?: boolean }[];
  color?: string;
  isPinned?: boolean;
  isArchived?: boolean;
  isTrashed?: boolean;
  labels?: { name?: string }[];
  sharees?: { email?: string; isOwner?: boolean; type?: string }[];
  attachments?: { filePath?: string; mimetype?: string }[];
  annotations?: TakeoutAnnotation[];
  userEditedTimestampUsec?: number;
  createdTimestampUsec?: number;
}

export interface ParsedTakeoutNote {
  fingerprint: string;
  type: 'text' | 'list';
  title: string;
  bodyText: string;
  /**
   * `html` is the item's formatting (bold, italic, underline, a heading), read
   * from Takeout's `textHtml` through the same sanitizer the API uses; present
   * only when the item has any (DECISIONS #71).
   */
  items: { text: string; checked: boolean; html?: string }[];
  color: NoteColor;
  pinned: boolean;
  archived: boolean;
  trashed: boolean;
  labels: string[];
  /** The note had collaborators in Keep (counted for the import report). */
  wasShared: boolean;
  /** Who they were. Kept as information for the owner; nothing is ever sent. */
  sharees: ParsedSharee[];
  /** The WEBLINK annotations that carry something worth showing. */
  links: ParsedLinkAnnotation[];
  attachmentPaths: { filePath: string; mimetype: string }[];
  createdAt: Date | null;
  editedAt: Date | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ANNOTATION_TEXT_MAX = 300;
const ANNOTATION_URL_MAX = 2000;
const ANNOTATIONS_PER_NOTE_MAX = 20;

/** The bare-email list a markdown export writes (`keep_sharees`), same rules as Takeout's. */
export function parseKeepSharees(emails: string[] | undefined): ParsedSharee[] {
  return parseSharees((emails ?? []).map((email) => ({ email })));
}

/** Sharees with a usable email: the owner's own entry, repeats and junk are dropped. */
function parseSharees(raw: TakeoutNote['sharees']): ParsedSharee[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ParsedSharee[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null || entry.isOwner === true) continue;
    if (typeof entry.email !== 'string') continue;
    const email = entry.email.trim().toLowerCase();
    if (email.length > 320 || !EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const type = typeof entry.type === 'string' ? entry.type.trim().slice(0, 32) : '';
    out.push({ email, type: type === '' ? null : type });
    if (out.length >= LIMITS.collaboratorsPerNoteMax) break;
  }
  return out;
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, max);
  return text === '' ? null : text;
}

/** http(s) only, and short enough for the cache's `text` columns to stay sane. */
function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > ANNOTATION_URL_MAX) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * WEBLINK annotations → what the link-preview cache needs. An entry with no
 * usable URL, or with nothing to show beside it, is dropped so the live
 * re-detection stays the fallback for that link. Malformed shapes never throw.
 */
function parseAnnotations(raw: TakeoutNote['annotations']): ParsedLinkAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const byUrl = new Map<string, ParsedLinkAnnotation>();
  for (const entry of raw.slice(0, ANNOTATIONS_PER_NOTE_MAX * 2)) {
    if (typeof entry !== 'object' || entry === null) continue;
    if (entry.source !== undefined && entry.source !== 'WEBLINK') continue;
    const target = httpUrl(entry.url);
    if (target === null) continue;
    const title = cleanText(entry.title, ANNOTATION_TEXT_MAX);
    const description = cleanText(entry.description, ANNOTATION_TEXT_MAX);
    const image =
      typeof entry.image === 'object' && entry.image !== null ? entry.image.url : entry.image;
    const imageUrl = httpUrl(entry.imageUrl) ?? httpUrl(image) ?? httpUrl(entry.thumbnailUrl);
    if (title === null && description === null && imageUrl === null) continue;
    const url = normalizeUrl(target);
    if (!byUrl.has(url)) byUrl.set(url, { url, title, description, imageUrl });
    if (byUrl.size >= ANNOTATIONS_PER_NOTE_MAX) break;
  }
  return [...byUrl.values()];
}

export function isKeepNoteEntry(fileName: string): boolean {
  return /(^|\/)Keep\/.+\.json$/i.test(fileName) || /^[^/]+\.json$/i.test(fileName);
}

/**
 * A list item's formatting from Takeout's `textHtml`, as the item would store
 * it if typed here: sanitized and rebuilt canonically, with `text` derived from
 * it so the plain projection matches what shows. Nothing when the html carries
 * no formatting, says nothing, or is too large to keep.
 */
function takeoutItemFormat(
  textHtml: string | undefined,
): { text: string; html: string } | Record<string, never> {
  if (typeof textHtml !== 'string' || textHtml.trim() === '') return {};
  const rich = sanitizeItemHtml(textHtml);
  if (rich.html === '' || rich.text === '' || rich.html.length > LIMITS.itemHtmlMax) return {};
  return { text: rich.text.slice(0, LIMITS.itemTextMax), html: rich.html };
}

/**
 * Parses one Takeout JSON payload into our import shape. Returns null for
 * payloads that are not Keep notes. The fingerprint is a stable hash of the
 * content → idempotent re-imports via the (owner_id, fingerprint) index.
 */
export function parseTakeoutNote(json: unknown): ParsedTakeoutNote | null {
  if (typeof json !== 'object' || json === null) return null;
  const note = json as TakeoutNote;
  const isList = Array.isArray(note.listContent);
  const hasText = typeof note.textContent === 'string' || typeof note.textContentHtml === 'string';
  if (!isList && !hasText && !note.title && !Array.isArray(note.attachments)) return null;

  const title = (note.title ?? '').slice(0, LIMITS.noteTitleMax);
  const bodyText = (note.textContent ?? '').slice(0, LIMITS.noteBodyTextMax);
  const items = (note.listContent ?? [])
    .filter((i) => typeof i.text === 'string')
    .slice(0, LIMITS.itemsPerNoteMax)
    .map((i) => ({
      text: (i.text ?? '').slice(0, LIMITS.itemTextMax),
      checked: i.isChecked === true,
      ...takeoutItemFormat(i.textHtml),
    }));

  const labels = [
    ...new Set(
      (note.labels ?? [])
        .map((l) => (l.name ?? '').trim())
        .filter((n) => n.length > 0)
        .map((n) => n.slice(0, LIMITS.labelNameMax)),
    ),
  ];

  const color = TAKEOUT_COLOR_MAP[note.color ?? 'DEFAULT'] ?? 'default';

  const usecToDate = (usec: number | undefined): Date | null =>
    typeof usec === 'number' && usec > 0 ? new Date(Math.floor(usec / 1000)) : null;

  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        title,
        bodyText,
        // Without the formatting: notes imported before it was read must
        // still be recognised, not imported a second time.
        items: items.map(({ text, checked }) => ({ text, checked })),
        created: note.createdTimestampUsec ?? 0,
      }),
    )
    .digest('hex');

  return {
    fingerprint,
    type: isList ? 'list' : 'text',
    title,
    bodyText,
    items,
    color,
    pinned: note.isPinned === true,
    archived: note.isArchived === true,
    trashed: note.isTrashed === true,
    labels,
    // Exports list the owner among the sharees; only other people mean shared.
    wasShared: Array.isArray(note.sharees) && note.sharees.some((s) => s?.isOwner !== true),
    sharees: parseSharees(note.sharees),
    links: parseAnnotations(note.annotations),
    attachmentPaths: (note.attachments ?? [])
      .filter((a) => typeof a.filePath === 'string')
      .map((a) => ({ filePath: a.filePath ?? '', mimetype: a.mimetype ?? '' })),
    createdAt: usecToDate(note.createdTimestampUsec),
    editedAt: usecToDate(note.userEditedTimestampUsec),
  };
}
