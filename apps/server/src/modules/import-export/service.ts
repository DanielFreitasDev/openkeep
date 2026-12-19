import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import {
  LIMITS,
  labelPathMap,
  markdownFileName,
  metaBackground,
  metaColor,
  noteToMarkdown,
  parseMarkdownNote,
  positionAfter,
  positionsBetween,
  splitLabelPath,
} from '@openkeep/shared';
import { ZipArchive } from 'archiver';
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, type SQL, sql } from 'drizzle-orm';
import yauzl from 'yauzl';
import type { Db } from '../../db/client.js';
import { attachments as attachmentsTable } from '../../db/schema/attachments.js';
import { user as userTable } from '../../db/schema/auth.js';
import { userJobs } from '../../db/schema/jobs.js';
import { labels as labelsTable, noteLabels } from '../../db/schema/labels.js';
import { noteItems, noteKeepSharees, noteMembers, notes } from '../../db/schema/notes.js';
import { errors } from '../../lib/errors.js';
import {
  detectLinks,
  htmlToPlainText,
  plainTextToHtml,
  sanitizeItemHtml,
  sanitizeNoteHtml,
} from '../../lib/sanitize.js';
import type { Storage } from '../../lib/storage.js';
import type { QuotaOpts } from '../attachments/service.js';
import { importMediaAttachment } from '../attachments/service.js';
import { listLabels } from '../labels/service.js';
import { storeAnnotatedPreviews } from '../link-preview/service.js';
import { listNotes, snapshotVersion } from '../notes/service.js';
import { getSettings } from '../settings/service.js';
import {
  type ParsedSharee,
  type ParsedTakeoutNote,
  parseKeepSharees,
  parseTakeoutNote,
} from './takeout.js';

export type JobRow = typeof userJobs.$inferSelect;

export async function createJob(
  db: Db,
  userId: string,
  kind: 'import' | 'export',
  fileKey?: string,
): Promise<JobRow> {
  const [job] = await db
    .insert(userJobs)
    .values({ userId, kind, ...(fileKey ? { fileKey } : {}) })
    .returning();
  return job!;
}

export async function getJob(db: Db, userId: string, jobId: string): Promise<JobRow> {
  const [job] = await db
    .select()
    .from(userJobs)
    .where(and(eq(userJobs.id, jobId), eq(userJobs.userId, userId)))
    .limit(1);
  if (!job) throw errors.notFound();
  return job;
}

async function updateJob(db: Db, jobId: string, patch: Partial<typeof userJobs.$inferInsert>) {
  await db.update(userJobs).set(patch).where(eq(userJobs.id, jobId));
}

// ---------------------------------------------------------------- import

interface ImportZip {
  notes: { fileName: string; parsed: ParsedTakeoutNote }[];
  /** Markdown entries, read on demand — a vault can hold thousands of files. */
  markdown: { fileName: string; read: () => Promise<string | null> }[];
  /** Random-access read of one media entry by base name (null if absent/corrupt). */
  readMedia: (baseName: string) => Promise<Buffer | null>;
  close: () => void;
}

/** `.obsidian/`, `.git/`, `__MACOSX/` — tool state, never notes. */
function isToolFolder(name: string): boolean {
  return name.split('/').some((part) => part.startsWith('.') || part === '__MACOSX');
}

function bufferEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer | null> {
  return new Promise((resolve) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) return resolve(null);
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', () => resolve(null));
    });
  });
}

/**
 * Scans the zip once: JSON notes are parsed eagerly (small), media and
 * markdown entries are only indexed — bodies are read on demand per note, so
 * neither a photo-heavy Takeout nor a thousand-file vault sits fully in memory.
 *
 * One reader for both shapes because one archive can hold both, and because a
 * markdown vault is otherwise the same job: entries in, notes out.
 */
async function openImportZip(path: string): Promise<ImportZip> {
  const parsedNotes: { fileName: string; parsed: ParsedTakeoutNote }[] = [];
  const markdownEntries: { fileName: string; entry: yauzl.Entry }[] = [];
  const mediaEntries = new Map<string, yauzl.Entry>();

  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, zf) =>
      err ? reject(err) : resolve(zf),
    );
  });

  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: yauzl.Entry) => {
      const name = entry.fileName;
      const isJson = name.toLowerCase().endsWith('.json');
      const isMarkdown = /\.(md|markdown)$/i.test(name);
      const isMedia = /\.(jpe?g|png|gif|webp|3gp|m4a|mp3|ogg|aac|amr|wav)$/i.test(name);
      const skip =
        entry.uncompressedSize > 30 * 1024 * 1024 ||
        (!isJson && !isMarkdown && !isMedia) ||
        isToolFolder(name);
      if (skip) {
        zip.readEntry();
        return;
      }
      if (isMarkdown) {
        markdownEntries.push({ fileName: name, entry });
        zip.readEntry();
        return;
      }
      if (!isJson) {
        mediaEntries.set(name.split('/').pop() ?? name, entry);
        zip.readEntry();
        return;
      }
      void bufferEntry(zip, entry).then((buffer) => {
        if (buffer) {
          try {
            const parsed = parseTakeoutNote(JSON.parse(buffer.toString('utf8')));
            if (parsed) parsedNotes.push({ fileName: name, parsed });
          } catch {
            // not a Keep note — skip
          }
        }
        zip.readEntry();
      });
    });
    zip.on('end', resolve);
    zip.on('error', reject);
    zip.readEntry();
  });

  return {
    notes: parsedNotes,
    markdown: markdownEntries.map(({ fileName, entry }) => ({
      fileName,
      read: async () => (await bufferEntry(zip, entry))?.toString('utf8') ?? null,
    })),
    readMedia: (baseName) => {
      const entry = mediaEntries.get(baseName);
      return entry ? bufferEntry(zip, entry) : Promise.resolve(null);
    },
    close: () => zip.close(),
  };
}

/**
 * pg-boss `import-takeout` handler body — Takeout archives and markdown
 * vaults alike (the queue name predates the second shape; renaming it would
 * strand anything already queued).
 */
export async function runTakeoutImport(
  db: Db,
  storage: Storage,
  jobId: string,
  quota: QuotaOpts,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const [job] = await db.select().from(userJobs).where(eq(userJobs.id, jobId)).limit(1);
  if (job?.kind !== 'import' || !job.fileKey) return;
  const userId = job.userId;

  await updateJob(db, jobId, { status: 'running' });
  let zip: ImportZip | null = null;
  try {
    zip = await openImportZip(storage.scratchPath(job.fileKey));
    const entries = zip.notes;
    const markdownEntries = zip.markdown;
    const total = entries.length + markdownEntries.length;
    await updateJob(db, jobId, { total });

    let done = 0;
    let imported = 0;
    let skipped = 0;
    // Sharing is never re-created on import: the report counts the notes that
    // were shared in Keep, and who with is kept for the owner to act on.
    let shared = 0;
    const ownerEmail = await emailOf(db, userId);

    const tick = async () => {
      done++;
      if (done % 5 === 0 || done === total) {
        await updateJob(db, jobId, { progress: done });
        onProgress?.(done, total);
      }
    };

    for (const { parsed } of entries) {
      const outcome = await importOneNote(
        db,
        storage,
        userId,
        parsed,
        zip.readMedia,
        quota,
        ownerEmail,
      );
      if (outcome === 'imported') imported++;
      else skipped++;
      if (parsed.wasShared) shared++;
      await tick();
    }

    for (const entry of markdownEntries) {
      const text = await entry.read();
      const outcome =
        text === null
          ? 'skipped'
          : await importMarkdownNote(db, userId, entry.fileName, text).catch(() => 'skipped');
      if (outcome === 'imported') imported++;
      else skipped++;
      await tick();
    }

    await updateJob(db, jobId, {
      status: 'done',
      progress: done,
      finishedAt: new Date(),
      summary: JSON.stringify({ imported, skipped, shared }),
      fileKey: null,
    });
  } catch (err) {
    await updateJob(db, jobId, {
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 500) : 'import failed',
      finishedAt: new Date(),
      fileKey: null,
    });
  } finally {
    zip?.close();
    await storage.remove('exports', job.fileKey);
  }
}

/**
 * Find-or-create per **path**, respecting the 50 cap (over-cap labels are
 * dropped). `Work/Clients/ACME` walks down segment by segment, creating each
 * missing ancestor, so a markdown round-trip restores the nesting the export
 * wrote. A Takeout file has no nesting and simply arrives as one segment.
 */
async function attachLabels(
  tx: Parameters<Parameters<Db['transaction']>[0]>[0],
  userId: string,
  noteId: string,
  paths: string[],
): Promise<void> {
  /** "child of this parent", with NULL spelled out — a root has no id to match. */
  const under = (id: string | null): SQL =>
    id === null ? isNull(labelsTable.parentId) : eq(labelsTable.parentId, id);

  for (const path of paths) {
    const segments = splitLabelPath(path);
    let parentId: string | null = null;
    let labelId: string | undefined;

    for (const segment of segments) {
      const name = segment.slice(0, LIMITS.labelNameMax);
      const [existingLabel] = await tx
        .select({ id: labelsTable.id })
        .from(labelsTable)
        .where(
          and(
            eq(labelsTable.userId, userId),
            under(parentId),
            sql`lower(${labelsTable.name}) = ${name.toLowerCase()}`,
          ),
        )
        .limit(1);
      let id: string | undefined = existingLabel?.id;
      if (!id) {
        const [countRow] = await tx
          .select({ n: count() })
          .from(labelsTable)
          .where(eq(labelsTable.userId, userId));
        if ((countRow?.n ?? 0) >= LIMITS.labelsPerUserMax) break;
        // Imported labels append to their sibling group, like hand-made ones.
        const [last] = await tx
          .select({ position: labelsTable.position })
          .from(labelsTable)
          .where(and(eq(labelsTable.userId, userId), under(parentId)))
          .orderBy(desc(labelsTable.position))
          .limit(1);
        // Annotated: the loop feeds this row's id back into `parentId`, which
        // the very next query reads, and the inference would chase its own tail.
        const created: { id: string }[] = await tx
          .insert(labelsTable)
          .values({ userId, name, parentId, position: positionAfter(last?.position ?? null) })
          .onConflictDoNothing()
          .returning({ id: labelsTable.id });
        id = created[0]?.id;
      }
      // A missing ancestor means the cap cut the chain short: attach nothing
      // rather than filing the note under a half-built path.
      if (!id) {
        labelId = undefined;
        break;
      }
      parentId = id;
      labelId = id;
    }

    if (labelId) {
      await tx.insert(noteLabels).values({ noteId, userId, labelId }).onConflictDoNothing();
    }
  }
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

async function emailOf(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ email: userTable.email })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);
  return row?.email.toLowerCase() ?? '';
}

/**
 * Remembers who Keep had the note shared with. Information only: this writes
 * no membership and sends nothing — re-sharing is the owner's own click later.
 * The owner's own address (some exports list it without the owner flag) and
 * repeats are skipped, and re-running over the same note changes nothing.
 */
async function saveKeepSharees(
  db: Db | Tx,
  noteId: string,
  ownerEmail: string,
  sharees: ParsedSharee[],
): Promise<void> {
  const rows = sharees
    .filter((s) => s.email !== ownerEmail)
    .slice(0, LIMITS.collaboratorsPerNoteMax)
    .map((s) => ({ noteId, email: s.email, keepType: s.type }));
  if (rows.length > 0) await db.insert(noteKeepSharees).values(rows).onConflictDoNothing();
}

async function importOneNote(
  db: Db,
  storage: Storage,
  userId: string,
  parsed: ParsedTakeoutNote,
  readMedia: (baseName: string) => Promise<Buffer | null>,
  quota: QuotaOpts,
  ownerEmail: string,
): Promise<'imported' | 'skipped'> {
  // Idempotency: (owner_id, imported_fingerprint) partial unique index.
  const existing = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.ownerId, userId), eq(notes.importedFingerprint, parsed.fingerprint)))
    .limit(1);
  if (existing[0]) {
    // A note imported before sharees and link data were kept gets them now:
    // importing the same archive again is how an older import catches up.
    await saveKeepSharees(db, existing[0].id, ownerEmail, parsed.sharees);
    await storeAnnotatedPreviews(db, userId, parsed.links).catch(() => {});
    return 'skipped';
  }

  const bodyHtml =
    parsed.type === 'text' && parsed.bodyText ? plainTextToHtml(parsed.bodyText) : '';

  const noteId = await db.transaction(async (tx) => {
    const [note] = await tx
      .insert(notes)
      .values({
        ownerId: userId,
        type: parsed.type,
        title: parsed.title,
        bodyHtml,
        bodyText: parsed.type === 'text' ? parsed.bodyText : '',
        hasLinks: detectLinks(parsed.bodyText),
        importedFingerprint: parsed.fingerprint,
        // isTrashed restarts the 7-day clock from import time.
        trashedAt: parsed.trashed ? new Date() : null,
        lastEditedBy: userId,
        ...(parsed.createdAt ? { createdAt: parsed.createdAt } : {}),
        ...(parsed.editedAt ? { updatedAt: parsed.editedAt } : {}),
      })
      .returning();

    // Imported notes land at the BOTTOM of the board (Keep-like backfill).
    const [maxRow] = await tx
      .select({ position: noteMembers.position })
      .from(noteMembers)
      .where(eq(noteMembers.userId, userId))
      .orderBy(desc(noteMembers.position))
      .limit(1);
    await tx.insert(noteMembers).values({
      noteId: note!.id,
      userId,
      role: 'owner',
      pinned: parsed.pinned && !parsed.trashed,
      archived: parsed.archived && !parsed.trashed,
      color: parsed.color,
      position: positionAfter(maxRow?.position ?? null),
    });

    if (parsed.items.length > 0) {
      const positions = positionsBetween(null, null, parsed.items.length);
      await tx.insert(noteItems).values(
        parsed.items.map((item, i) => ({
          noteId: note!.id,
          text: item.text,
          html: item.html ?? '',
          checked: item.checked,
          position: positions[i]!,
        })),
      );
    }

    await attachLabels(tx, userId, note!.id, parsed.labels);
    await saveKeepSharees(tx, note!.id, ownerEmail, parsed.sharees);

    // Version capture "at import": the arriving content is the first snapshot.
    if (parsed.title !== '' || parsed.bodyText !== '' || parsed.items.length > 0) {
      await snapshotVersion(
        tx,
        note!,
        parsed.items.map((i) => ({
          text: i.text,
          html: i.html ?? '',
          checked: i.checked,
          indent: 0,
        })),
        userId,
      );
    }

    return note!.id;
  });

  // What Keep recorded about each link, so the chips draw without a fetch.
  // A failure here must not cost the note, which is already in.
  await storeAnnotatedPreviews(db, userId, parsed.links).catch(() => {});

  // Attachments outside the tx (sharp + file IO). Images and audio both
  // ingest; unrecognized/corrupt media is skipped.
  for (const att of parsed.attachmentPaths.slice(0, LIMITS.attachmentsPerNoteMax)) {
    const base = att.filePath.split('/').pop() ?? att.filePath;
    const buffer = await readMedia(base);
    if (!buffer) continue;
    // Media the pipeline will not take is skipped, and so is media the account
    // has no room for: the notes themselves still arrive, and the alternative
    // (failing the whole archive on the byte that crossed the line) is worse.
    await importMediaAttachment(db, storage, userId, noteId, buffer, quota).catch(() => {
      // corrupt / unsupported media, or a full account — skip
    });
  }

  return 'imported';
}

// ------------------------------------------------------- markdown import

/** Body html that respects both caps, degrading to plain text if it has to. */
function fitBody(html: string): { bodyHtml: string; bodyText: string } {
  let bodyHtml = sanitizeNoteHtml(html);
  let bodyText = htmlToPlainText(bodyHtml);
  while (bodyText.length > LIMITS.noteBodyTextMax || bodyHtml.length > LIMITS.noteBodyHtmlMax) {
    bodyText = bodyText.slice(0, Math.min(LIMITS.noteBodyTextMax, Math.floor(bodyText.length / 2)));
    bodyHtml = plainTextToHtml(bodyText);
  }
  return { bodyHtml, bodyText };
}

const isoDate = (value: string | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * One `.md` file → one note. Used by the zip job (a whole vault) and by the
 * direct upload route (a handful of files), so the two paths cannot drift.
 *
 * The fingerprint covers the file name and its bytes, which makes re-importing
 * an unchanged vault a no-op — the same promise the Takeout import makes — and
 * still lets an edited file come in as a new note.
 */
export async function importMarkdownNote(
  db: Db,
  userId: string,
  fileName: string,
  text: string,
): Promise<'imported' | 'skipped'> {
  const baseName = fileName.split('/').pop() ?? fileName;
  const parsed = parseMarkdownNote(text, baseName);
  if (parsed.title === '' && parsed.bodyHtml === '' && parsed.items.length === 0) return 'skipped';

  const fingerprint = createHash('sha256').update(`markdown\0${baseName}\0${text}`).digest('hex');
  const existing = await db
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.ownerId, userId), eq(notes.importedFingerprint, fingerprint)))
    .limit(1);
  if (existing.length > 0) return 'skipped';

  // A list can carry text too: the prose above a mixed note's checklist.
  const { bodyHtml, bodyText } =
    parsed.bodyHtml === '' ? { bodyHtml: '', bodyText: '' } : fitBody(parsed.bodyHtml);
  const { meta } = parsed;
  const createdAt = isoDate(meta.created);
  const updatedAt = isoDate(meta.updated);
  const items = parsed.items.slice(0, LIMITS.itemsPerNoteMax);
  // Front matter an export wrote: who Keep had the note shared with. Re-checked
  // like the Takeout's own, because a hand-edited file can say anything.
  const ownerEmail = await emailOf(db, userId);
  const keepSharees = parseKeepSharees(meta.keepSharees);

  await db.transaction(async (tx) => {
    const [note] = await tx
      .insert(notes)
      .values({
        ownerId: userId,
        type: parsed.type,
        title: parsed.title,
        bodyHtml,
        bodyText,
        hasLinks: detectLinks(bodyText) || bodyHtml.includes('<a href='),
        importedFingerprint: fingerprint,
        lastEditedBy: userId,
        ...(createdAt ? { createdAt } : {}),
        ...(updatedAt ? { updatedAt } : {}),
      })
      .returning();

    const [maxRow] = await tx
      .select({ position: noteMembers.position })
      .from(noteMembers)
      .where(eq(noteMembers.userId, userId))
      .orderBy(desc(noteMembers.position))
      .limit(1);
    await tx.insert(noteMembers).values({
      noteId: note!.id,
      userId,
      role: 'owner',
      pinned: meta.pinned === true,
      archived: meta.archived === true,
      color: metaColor(meta),
      background: metaBackground(meta),
      position: positionAfter(maxRow?.position ?? null),
    });

    if (items.length > 0) {
      const positions = positionsBetween(null, null, items.length);
      await tx.insert(noteItems).values(
        items.map((item, i) => ({
          noteId: note!.id,
          // The parser rebuilt the html from markdown; the server's own item
          // sanitizer still has the last word on what is stored.
          ...(item.html === '' ? { text: item.text, html: '' } : sanitizeItemHtml(item.html)),
          checked: item.checked,
          indent: item.indent,
          position: positions[i]!,
        })),
      );
    }

    await attachLabels(tx, userId, note!.id, meta.labels ?? []);
    await saveKeepSharees(tx, note!.id, ownerEmail, keepSharees);
    await snapshotVersion(tx, note!, items, userId);
  });

  return 'imported';
}

/** Direct `.md` upload (no zip): small batches import inline, in order. */
export async function importMarkdownFiles(
  db: Db,
  userId: string,
  files: { fileName: string; text: string }[],
): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (const file of files) {
    const outcome = await importMarkdownNote(db, userId, file.fileName, file.text).catch(
      () => 'skipped' as const,
    );
    if (outcome === 'imported') imported++;
    else skipped++;
  }
  return { imported, skipped };
}

// ---------------------------------------------------------------- export

/**
 * Write one account's complete export archive to `outPath`. Shared by the
 * on-demand export job and the scheduled backup, so a backup is byte-for-byte
 * the same thing the user can download from Settings — one format to restore.
 */
export async function writeExportZip(
  db: Db,
  storage: Storage,
  userId: string,
  outPath: string,
): Promise<{ notes: number; labels: number }> {
  const output = fs.createWriteStream(outPath);
  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.pipe(output);
  // A failing entry (an object that errors mid-stream) must fail the export, not crash the
  // process on an unhandled 'error' event or leave a zip that quietly lacks the file.
  const archiveFailed = new Promise<never>((_, reject) => {
    archive.once('error', reject);
    output.once('error', reject);
  });
  archiveFailed.catch(() => {});
  try {
    return await buildExportZip(db, storage, userId, archive, output, archiveFailed);
  } catch (err) {
    archive.abort();
    output.destroy();
    throw err;
  }
}

async function buildExportZip(
  db: Db,
  storage: Storage,
  userId: string,
  archive: ZipArchive,
  output: fs.WriteStream,
  archiveFailed: Promise<never>,
): Promise<{ notes: number; labels: number }> {
  // `reveal`: the archive is a BACKUP, not a view. Redacting protected notes
  // here would hand the user a zip that silently lost their content — and the
  // job runs with no request behind it, so the flag has to be explicit. The
  // `locked` flag travels in notes.json, so a restore puts the curtain back.
  const allNotes = await listNotes(db, userId, undefined, undefined, true);
  const allLabels = await listLabels(db, userId);
  const settings = await getSettings(db, userId);

  archive.append(
    JSON.stringify({ app: 'OpenKeep', version: 1, exportedAt: new Date().toISOString() }, null, 2),
    { name: 'manifest.json' },
  );
  archive.append(JSON.stringify(allNotes, null, 2), { name: 'notes.json' });
  archive.append(JSON.stringify(allLabels, null, 2), { name: 'labels.json' });
  archive.append(JSON.stringify(settings, null, 2), { name: 'settings.json' });

  // A second, human-readable copy of every note. notes.json is the exact
  // backup; markdown/ is what opens in Obsidian, Joplin or any editor — and
  // what /api/import/markdown reads back, front matter and all.
  // Front matter carries full paths, so re-importing the markdown rebuilds the
  // tree instead of flattening every sub-label onto the root.
  const labelNames = labelPathMap(allLabels);
  const usedNames = new Set<string>();
  for (const note of allNotes) {
    const markdown = noteToMarkdown(note, {
      labels: note.labelIds
        .map((id) => labelNames.get(id))
        .filter((name): name is string => name !== undefined),
      color: note.color,
      background: note.background,
      pinned: note.pinned,
      archived: note.archived,
      keepSharees: (note.keepSharees ?? []).map((s) => s.email),
      created: note.createdAt,
      updated: note.updatedAt,
    });
    if (markdown.trim() === '') continue;
    // The id suffix already makes names unique; this only guards a zip entry
    // colliding after the title was flattened for the file system.
    let name = markdownFileName(note.title, note.id);
    while (usedNames.has(name)) name = `_${name}`;
    usedNames.add(name);
    archive.append(markdown, { name: `markdown/${note.trashedAt ? 'trash/' : ''}${name}` });
  }

  for (const note of allNotes) {
    for (const att of note.attachments) {
      const [row] = await db
        .select({ storageKey: attachmentsTable.storageKey })
        .from(attachmentsTable)
        .where(eq(attachmentsTable.id, att.id))
        .limit(1);
      if (!row) continue;
      const object = await storage.open('attachments', row.storageKey);
      if (!object) continue;
      // One object at a time: the zip reads each stream to its end before the next one
      // is opened, so a large library never holds more than one connection open.
      const name = `attachments/${note.id}/${row.storageKey}`;
      const written = new Promise<void>((resolve) => {
        const onEntry = (entry: { name: string }) => {
          if (entry.name !== name) return;
          archive.off('entry', onEntry);
          resolve();
        };
        archive.on('entry', onEntry);
      });
      archive.append(object.stream, { name });
      await Promise.race([written, archiveFailed]);
    }
  }

  await archive.finalize();
  await Promise.race([once(output, 'close'), archiveFailed]);
  return { notes: allNotes.length, labels: allLabels.length };
}

/** pg-boss `export-user-data` handler body. */
export async function runExport(db: Db, storage: Storage, jobId: string): Promise<void> {
  const [job] = await db.select().from(userJobs).where(eq(userJobs.id, jobId)).limit(1);
  if (job?.kind !== 'export') return;

  await updateJob(db, jobId, { status: 'running' });
  try {
    const fileKey = storage.newKey('zip');
    const summary = await writeExportZip(db, storage, job.userId, storage.scratchPath(fileKey));
    await updateJob(db, jobId, {
      status: 'done',
      fileKey,
      finishedAt: new Date(),
      expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      summary: JSON.stringify(summary),
    });
  } catch (err) {
    await updateJob(db, jobId, {
      status: 'failed',
      error: err instanceof Error ? err.message.slice(0, 500) : 'export failed',
      finishedAt: new Date(),
    });
  }
}

/** Daily cleanup: expired export zips (24h TTL). */
export async function cleanupExpiredExports(
  db: Db,
  storage: Storage,
  now = new Date(),
): Promise<number> {
  const expired = await db
    .select()
    .from(userJobs)
    .where(
      and(eq(userJobs.kind, 'export'), eq(userJobs.status, 'done'), lt(userJobs.expiresAt, now)),
    );
  for (const job of expired) {
    if (job.fileKey) await storage.remove('exports', job.fileKey);
    await updateJob(db, job.id, { fileKey: null });
  }
  return expired.length;
}

/**
 * Crash recovery: imports stuck pending/running for >24h (worker died) are
 * failed and their zips released so the reconcile below can collect them.
 */
export async function cleanupStaleImports(
  db: Db,
  storage: Storage,
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - 24 * 3600 * 1000);
  const stale = await db
    .select()
    .from(userJobs)
    .where(
      and(
        eq(userJobs.kind, 'import'),
        inArray(userJobs.status, ['pending', 'running']),
        lt(userJobs.createdAt, cutoff),
      ),
    );
  for (const job of stale) {
    if (job.fileKey) await storage.remove('exports', job.fileKey);
    await updateJob(db, job.id, {
      status: 'failed',
      error: 'import abandoned (worker restart)',
      finishedAt: now,
      fileKey: null,
    });
  }
  return stale.length;
}

/**
 * Storage ↔ rows reconcile: delete objects no row references (crashed uploads,
 * failed deletes), on the disk or in the bucket alike. A 24h mtime grace keeps
 * in-flight writes safe; the listing is paged, so a big bucket is never held whole.
 */
export async function reconcileStorage(
  db: Db,
  storage: Storage,
  now = new Date(),
): Promise<number> {
  const graceMs = 24 * 3600 * 1000;
  const known: Record<'attachments' | 'thumbs' | 'exports', Set<string>> = {
    attachments: new Set(),
    thumbs: new Set(),
    exports: new Set(),
  };
  const attRows = await db
    .select({ storageKey: attachmentsTable.storageKey, thumbKey: attachmentsTable.thumbKey })
    .from(attachmentsTable);
  for (const row of attRows) {
    known.attachments.add(row.storageKey);
    if (row.thumbKey) known.thumbs.add(row.thumbKey);
  }
  const jobRows = await db
    .select({ fileKey: userJobs.fileKey })
    .from(userJobs)
    .where(isNotNull(userJobs.fileKey));
  for (const row of jobRows) {
    if (row.fileKey) known.exports.add(row.fileKey);
  }

  let removed = 0;
  for (const area of ['attachments', 'thumbs', 'exports'] as const) {
    for await (const file of storage.list(area)) {
      if (!known[area].has(file.key) && now.getTime() - file.mtimeMs > graceMs) {
        await storage.remove(area, file.key);
        removed++;
      }
    }
  }
  return removed;
}
