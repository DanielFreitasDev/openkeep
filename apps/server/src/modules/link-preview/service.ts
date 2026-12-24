import { createHash } from 'node:crypto';
import type { LinkPreview } from '@openkeep/shared';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { linkPreviews } from '../../db/schema/attachments.js';
import type { FetchedPreview } from './fetcher.js';

const OK_TTL_MS = 7 * 24 * 3600 * 1000;
const FAILED_TTL_MS = 24 * 3600 * 1000;
/** What Keep recorded is the owner's own record, so it outlives a live fetch. */
const ANNOTATION_TTL_MS = 30 * 24 * 3600 * 1000;

export function normalizeUrl(raw: string): string {
  const url = new URL(raw);
  url.hash = '';
  return url.toString();
}

export function urlHashOf(normalizedUrl: string): string {
  return createHash('sha256').update(normalizedUrl).digest('hex');
}

/**
 * Cache key of a preview that came from a Takeout annotation. The cache is
 * global (one fetched page serves everybody), so what one person's archive
 * *claims* about a link must never answer for another person's note: the key
 * carries the account, and only that account's lookups consult it.
 */
export function annotationHashOf(userId: string, normalizedUrl: string): string {
  return createHash('sha256').update(`annotation\0${userId}\0${normalizedUrl}`).digest('hex');
}

export interface AnnotatedLink {
  /** Already normalized (see `normalizeUrl`). */
  url: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
}

/**
 * Stores the title, description and picture Keep recorded for a link as this
 * account's preview of it. Pure database work: nothing is fetched, so the
 * SSRF rules have nothing to guard here, and the picture is only ever a URL
 * the browser loads — exactly as for a fetched preview.
 */
export async function storeAnnotatedPreviews(
  db: Db,
  userId: string,
  links: AnnotatedLink[],
): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ANNOTATION_TTL_MS);
  for (const link of links) {
    const values = {
      url: link.url,
      status: 'ok',
      title: link.title,
      description: link.description,
      siteName: null,
      faviconUrl: null,
      imageUrl: link.imageUrl,
      fetchedAt: now,
      expiresAt,
    };
    await db
      .insert(linkPreviews)
      .values({ urlHash: annotationHashOf(userId, link.url), ...values })
      .onConflictDoUpdate({ target: linkPreviews.urlHash, set: values });
  }
}

type PreviewRow = typeof linkPreviews.$inferSelect;

function toDto(row: PreviewRow): LinkPreview {
  return {
    url: row.url,
    status: row.status as LinkPreview['status'],
    title: row.title,
    description: row.description,
    siteName: row.siteName,
    faviconUrl: row.faviconUrl,
    imageUrl: row.imageUrl,
  };
}

/**
 * Cache lookup. Returns fresh entries; (re)marks pending + asks the caller to
 * enqueue a fetch when missing or expired.
 */
export async function getOrQueue(
  db: Db,
  rawUrl: string,
  /** The asking account: what its own Takeout recorded answers before the shared cache. */
  userId?: string,
): Promise<{ preview: LinkPreview; enqueue: string | null }> {
  const normalized = normalizeUrl(rawUrl);
  const now = Date.now();

  if (userId !== undefined) {
    const [annotated] = await db
      .select()
      .from(linkPreviews)
      .where(
        and(
          eq(linkPreviews.urlHash, annotationHashOf(userId, normalized)),
          eq(linkPreviews.status, 'ok'),
        ),
      )
      .limit(1);
    if (annotated?.expiresAt && annotated.expiresAt.getTime() > now) {
      return { preview: toDto(annotated), enqueue: null };
    }
  }

  const hash = urlHashOf(normalized);
  const [row] = await db.select().from(linkPreviews).where(eq(linkPreviews.urlHash, hash)).limit(1);

  if (row && row.status !== 'pending' && row.expiresAt && row.expiresAt.getTime() > now) {
    return { preview: toDto(row), enqueue: null };
  }
  if (row?.status === 'pending') {
    return { preview: toDto(row), enqueue: null };
  }

  await db
    .insert(linkPreviews)
    .values({ urlHash: hash, url: normalized, status: 'pending' })
    .onConflictDoUpdate({ target: linkPreviews.urlHash, set: { status: 'pending' } });
  return {
    preview: {
      url: normalized,
      status: 'pending',
      title: null,
      description: null,
      siteName: null,
      faviconUrl: null,
      imageUrl: null,
    },
    enqueue: normalized,
  };
}

/**
 * The previews already held for these addresses, each under the address as it
 * was asked for: what the account's own Takeout recorded first, then the
 * shared cache. Nothing is queued here; a note goes out with what is known,
 * and whoever looks at it asks for the rest.
 */
export async function knownPreviews(
  db: Pick<Db, 'select'>,
  userId: string,
  urls: Iterable<string>,
): Promise<Map<string, LinkPreview>> {
  const hashes = new Map<string, [own: string, shared: string]>();
  for (const url of new Set(urls)) {
    if (!URL.canParse(url)) continue;
    const normalized = normalizeUrl(url);
    hashes.set(url, [annotationHashOf(userId, normalized), urlHashOf(normalized)]);
  }
  const found = new Map<string, LinkPreview>();
  if (hashes.size === 0) return found;
  const rows = await db
    .select()
    .from(linkPreviews)
    .where(
      and(
        eq(linkPreviews.status, 'ok'),
        inArray(linkPreviews.urlHash, [...hashes.values()].flat()),
      ),
    );
  const byHash = new Map(rows.map((row) => [row.urlHash, row]));
  for (const [url, [own, shared]] of hashes) {
    const row = byHash.get(own) ?? byHash.get(shared);
    if (row) found.set(url, { ...toDto(row), url });
  }
  return found;
}

export async function storeFetched(
  db: Db,
  normalizedUrl: string,
  result: FetchedPreview,
): Promise<void> {
  const hash = urlHashOf(normalizedUrl);
  const now = new Date();
  const expires = new Date(now.getTime() + (result.ok ? OK_TTL_MS : FAILED_TTL_MS));
  await db
    .insert(linkPreviews)
    .values({
      urlHash: hash,
      url: normalizedUrl,
      status: result.ok ? 'ok' : 'failed',
      title: result.title ?? null,
      description: result.description ?? null,
      siteName: result.siteName ?? null,
      faviconUrl: result.faviconUrl ?? null,
      imageUrl: result.imageUrl ?? null,
      fetchedAt: now,
      expiresAt: expires,
    })
    .onConflictDoUpdate({
      target: linkPreviews.urlHash,
      set: {
        status: result.ok ? 'ok' : 'failed',
        title: result.title ?? null,
        description: result.description ?? null,
        siteName: result.siteName ?? null,
        faviconUrl: result.faviconUrl ?? null,
        imageUrl: result.imageUrl ?? null,
        fetchedAt: now,
        expiresAt: expires,
      },
    });
}

export async function pruneExpiredPreviews(db: Db, now = new Date()): Promise<number> {
  const gone = await db
    .delete(linkPreviews)
    .where(lt(linkPreviews.expiresAt, new Date(now.getTime() - 24 * 3600 * 1000)))
    .returning({ urlHash: linkPreviews.urlHash });
  return gone.length;
}
