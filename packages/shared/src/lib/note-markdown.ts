/**
 * A whole note ↔ a `.md` file.
 *
 * The file is plain markdown a human (or Obsidian, or Joplin) can read: `# `
 * title, then the body — checklists as `- [ ]` / `- [x]` task items, indented
 * children under their parent. Everything the note carries that markdown has
 * no syntax for (labels, color, pin state, timestamps) rides in optional YAML
 * front matter, which the backup export writes and the importer reads back, so
 * export → import is a round trip rather than a downgrade.
 */

import { NOTE_BACKGROUNDS, type NoteBackground } from '../constants/backgrounds.js';
import { NOTE_COLORS, type NoteColor } from '../constants/colors.js';
import { LIMITS } from '../constants/limits.js';
import {
  itemFields,
  parseItemHtml,
  type RichItem,
  richItemOf,
  runsToInlineHtml,
} from './item-html.js';
import { markdownToHtml, renderMarkdown } from './markdown.js';
import { htmlToMarkdown } from './markdown-serialize.js';

export interface MarkdownNoteInput {
  title: string;
  type: 'text' | 'list';
  /** On a list, the text above the checklist (a mixed note, DECISIONS #72). */
  bodyHtml: string;
  items: { text: string; html?: string; checked: boolean; indent: 0 | 1 }[];
}

/** One markdown task item as the importer reads it back. */
export interface MarkdownItem {
  text: string;
  /** Item html (COMP-02); `''` when the item is plain. */
  html: string;
  checked: boolean;
  indent: 0 | 1;
}

export interface MarkdownFrontMatter {
  /** Only read on import — export puts the title in the `# ` heading. */
  title?: string;
  labels?: string[];
  color?: string;
  background?: string;
  pinned?: boolean;
  archived?: boolean;
  created?: string;
  updated?: string;
  /** Emails the note was shared with in Google Keep (information, never a share). */
  keepSharees?: string[];
  /**
   * `markdown`: the task items' text is markdown (marks, a heading marker,
   * escapes), as OpenKeep writes it since list items hold formatting. Absent,
   * as in older exports and other apps' files, an item's text is read as
   * written: a literal `*` an old export never escaped stays a `*`.
   */
  itemFormat?: 'markdown';
}

/** Characters no file system (or zip entry) should have to carry. */
const RESERVED_RE = /[\\/:*?"<>|]/;

const TASK_RE = /^([ \t]*)[-*+][ \t]+\[([ xX])\][ \t]*(.*)$/;

/** Quotes only what a YAML flow sequence would otherwise read as structure. */
function yamlString(value: string): string {
  return /^[\w./ -]+$/.test(value) && value.trim() === value
    ? value
    : `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function renderFrontMatter(meta: MarkdownFrontMatter): string {
  const lines: string[] = [];
  if (meta.labels && meta.labels.length > 0) {
    lines.push(`labels: [${meta.labels.map(yamlString).join(', ')}]`);
  }
  if (meta.color && meta.color !== 'default') lines.push(`color: ${meta.color}`);
  if (meta.background && meta.background !== 'none') lines.push(`background: ${meta.background}`);
  if (meta.pinned) lines.push('pinned: true');
  if (meta.archived) lines.push('archived: true');
  if (meta.keepSharees && meta.keepSharees.length > 0) {
    lines.push(`keep_sharees: [${meta.keepSharees.map(yamlString).join(', ')}]`);
  }
  if (meta.created) lines.push(`created: ${meta.created}`);
  if (meta.updated) lines.push(`updated: ${meta.updated}`);
  if (meta.itemFormat) lines.push(`item_format: ${meta.itemFormat}`);
  return lines.length === 0 ? '' : `---\n${lines.join('\n')}\n---\n\n`;
}

/**
 * One item's text as markdown: its marks as `**bold**`, `*italic*` and
 * `<u>underline</u>`, and a heading item behind a `# ` (Heading 1) or `## `
 * (Heading 2) marker — the same marker a heading has anywhere in markdown,
 * placed after the task box. Characters that would read as markup are escaped.
 */
export function itemToMarkdown(item: { text: string; html?: string }): string {
  const rich = richItemOf(item);
  // The serializer escapes a leading `# `, so a plain item that starts with
  // one does not come back as a heading.
  const body = htmlToMarkdown(`<p>${runsToInlineHtml(rich.runs)}</p>`)
    .replace(/\s*\n\s*/g, ' ')
    .trim();
  if (rich.block === 'h1') return `# ${body}`;
  if (rich.block === 'h2') return `## ${body}`;
  return body;
}

const ITEM_MARKDOWN_TAGS = new Set(['p', 'h1', 'h2', 'strong', 'em', 'u', 'br']);

/**
 * The inverse of `itemToMarkdown`. Text with no markdown in it stays exactly
 * as written, and so does text whose markdown is something an item cannot
 * hold (a link, code, a third-level heading): an Obsidian task like
 * `- [ ] buy [milk](https://…)` keeps its brackets rather than losing the url.
 */
export function itemFromMarkdown(text: string): { text: string; html: string } {
  const html = markdownToHtml(text);
  if (html === null) return { text, html: '' };
  const tags = [...html.matchAll(/<\/?([a-z][a-z0-9]*)/g)].map((m) => m[1] ?? '');
  if (tags.some((tag) => !ITEM_MARKDOWN_TAGS.has(tag))) return { text, html: '' };
  const rich: RichItem = parseItemHtml(html);
  return itemFields(rich);
}

/** Checklist items → GitHub task list, with the one indent level the model has. */
function itemsToMarkdown(items: MarkdownNoteInput['items']): string {
  return items
    .map(
      (item) =>
        `${item.indent === 1 ? '  ' : ''}- [${item.checked ? 'x' : ' '}] ${itemToMarkdown(item)}`,
    )
    .join('\n');
}

/** Note → `.md` file contents. */
export function noteToMarkdown(note: MarkdownNoteInput, meta?: MarkdownFrontMatter): string {
  const parts: string[] = [];
  // Only a checklist whose markdown differs from its plain text needs the
  // marker; without it the importer reads items as written (older exports).
  const marked =
    note.type === 'list' && note.items.some((item) => itemToMarkdown(item) !== item.text);
  const frontMeta = marked ? { ...meta, itemFormat: 'markdown' as const } : meta;
  const front = frontMeta ? renderFrontMatter(frontMeta) : '';
  if (note.title.trim() !== '') parts.push(`# ${note.title.trim()}`);
  // A mixed note (DECISIONS #72) writes its text first and its checklist
  // after it, which is the shape the importer reads back as mixed.
  const text = note.bodyHtml === '' ? '' : htmlToMarkdown(note.bodyHtml);
  if (text.trim() !== '') parts.push(text);
  const list = note.type === 'list' ? itemsToMarkdown(note.items) : '';
  if (list.trim() !== '') parts.push(list);
  const joined = parts.join('\n\n');
  return `${front}${joined}${joined === '' ? '' : '\n'}`;
}

/** Comma split that respects quotes, so a label may contain a comma. */
function splitFlow(raw: string): string[] {
  const values: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const char of raw) {
    if (quote !== null) {
      if (char === quote) quote = null;
      current += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current += char;
    } else if (char === ',') {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values.filter((value) => value.trim() !== '');
}

/** Minimal YAML: `key: scalar` and `key: [a, b]`, which is all we ever write. */
function parseFrontMatter(text: string): { meta: MarkdownFrontMatter; rest: string } {
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!match) return { meta: {}, rest: text };
  const meta: MarkdownFrontMatter = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const entry = /^([A-Za-z_][\w-]*)[ \t]*:[ \t]*(.*)$/.exec(line);
    if (!entry) continue;
    const key = (entry[1] ?? '').toLowerCase();
    const raw = (entry[2] ?? '').trim();
    const unquote = (value: string) =>
      /^["'].*["']$/.test(value) ? value.slice(1, -1).replaceAll('\\"', '"') : value;
    if (key === 'labels' || key === 'tags') {
      const list = /^\[(.*)\]$/.exec(raw);
      const values = splitFlow(list?.[1] ?? raw);
      meta.labels = values.map((v) => unquote(v.trim()).replace(/^#/, '')).filter((v) => v !== '');
    } else if (key === 'keep_sharees') {
      const list = /^\[(.*)\]$/.exec(raw);
      meta.keepSharees = splitFlow(list?.[1] ?? raw)
        .map((v) => unquote(v.trim()))
        .filter((v) => v !== '');
    } else if (key === 'color') meta.color = unquote(raw);
    else if (key === 'background') meta.background = unquote(raw);
    else if (key === 'pinned') meta.pinned = raw === 'true';
    else if (key === 'archived') meta.archived = raw === 'true';
    else if (key === 'created' || key === 'date') meta.created = unquote(raw);
    else if (key === 'updated') meta.updated = unquote(raw);
    else if (key === 'title') meta.title = unquote(raw);
    else if (key === 'item_format' && unquote(raw) === 'markdown') meta.itemFormat = 'markdown';
  }
  return { meta, rest: text.slice(match[0].length) };
}

export interface ParsedMarkdownNote {
  title: string;
  type: 'text' | 'list';
  /** On a list, the text above its checklist (a mixed note). */
  bodyHtml: string;
  bodyMarkdown: string;
  items: MarkdownItem[];
  meta: MarkdownFrontMatter;
}

function taskItem(line: string, markdown: boolean): MarkdownItem {
  const [, indent = '', mark = ' ', itemText = ''] = TASK_RE.exec(line) ?? [];
  const raw = itemText.trim();
  const content = markdown ? itemFromMarkdown(raw) : { text: raw, html: '' };
  const capped =
    content.text.length > LIMITS.itemTextMax
      ? { text: content.text.slice(0, LIMITS.itemTextMax), html: '' }
      : content;
  return {
    ...capped,
    checked: mark.toLowerCase() === 'x',
    indent: (indent.replace(/\t/g, '  ').length >= 2 ? 1 : 0) as 0 | 1,
  };
}

/**
 * `.md` file → note fields.
 *
 * The title comes from a leading `# ` heading (consumed, Obsidian-style) or
 * the file name. A file whose body is nothing but task items becomes a
 * checklist note — the shape people actually keep TODO files in — while a file
 * that merely contains some becomes a text note with the boxes as literal
 * text, because the note model has one checklist per note and no way to
 * interleave it with prose.
 */
export function parseMarkdownNote(text: string, fileName = ''): ParsedMarkdownNote {
  const { meta, rest } = parseFrontMatter(text.replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  const lines = rest.split('\n');

  let title = '';
  let start = 0;
  while (start < lines.length && lines[start]!.trim() === '') start++;
  const heading = /^#[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(lines[start] ?? '');
  if (meta.title !== undefined && meta.title !== '') {
    title = meta.title;
  } else if (heading) {
    title = (heading[1] ?? '').trim();
    start++;
  } else {
    title = fileName
      .replace(/\.(md|markdown|txt)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
  }

  // Capped before parsing: a 200 KB file should cost a truncated note, not a
  // parse of everything followed by a truncated note.
  const body = lines
    .slice(start)
    .join('\n')
    .slice(0, LIMITS.noteBodyTextMax)
    .replace(/^\n+/, '')
    .replace(/\s+$/, '');
  const bodyLines = body === '' ? [] : body.split('\n');
  const contentLines = bodyLines.filter((line) => line.trim() !== '');
  const taskLines = contentLines.filter((line) => TASK_RE.test(line));
  const isChecklist = contentLines.length > 0 && taskLines.length === contentLines.length;

  if (isChecklist) {
    return {
      title: title.slice(0, LIMITS.noteTitleMax),
      type: 'list',
      bodyHtml: '',
      bodyMarkdown: '',
      items: taskLines
        .slice(0, LIMITS.itemsPerNoteMax)
        .map((line) => taskItem(line, meta.itemFormat === 'markdown')),
      meta,
    };
  }

  // Prose, then nothing but task items to the end.
  let tail = bodyLines.length;
  while (tail > 0 && (bodyLines[tail - 1]!.trim() === '' || TASK_RE.test(bodyLines[tail - 1]!))) {
    tail--;
  }
  const tasks = bodyLines.slice(tail).filter((line) => line.trim() !== '');
  if (tasks.length > 0 && tail > 0) {
    const prose = bodyLines.slice(0, tail).join('\n').replace(/\s+$/, '');
    return {
      title: title.slice(0, LIMITS.noteTitleMax),
      type: 'list',
      bodyHtml: renderMarkdown(prose),
      bodyMarkdown: prose,
      items: tasks
        .slice(0, LIMITS.itemsPerNoteMax)
        .map((line) => taskItem(line, meta.itemFormat === 'markdown')),
      meta,
    };
  }

  return {
    title: title.slice(0, LIMITS.noteTitleMax),
    type: 'text',
    bodyHtml: renderMarkdown(body),
    bodyMarkdown: body,
    items: [],
    meta,
  };
}

/** Front-matter color/background, narrowed to what the note model accepts. */
export function metaColor(meta: MarkdownFrontMatter): NoteColor {
  const color = meta.color as NoteColor | undefined;
  return color && (NOTE_COLORS as readonly string[]).includes(color) ? color : 'default';
}

export function metaBackground(meta: MarkdownFrontMatter): NoteBackground {
  const background = meta.background as NoteBackground | undefined;
  return background && (NOTE_BACKGROUNDS as readonly string[]).includes(background)
    ? background
    : 'none';
}

/** `My note.md` — a file name that survives zips and file systems. */
export function markdownFileName(title: string, id: string): string {
  const base = [...title.trim()]
    // Path separators, wildcards and control characters all become spaces;
    // the id suffix is what actually keeps names unique.
    .map((char) => (RESERVED_RE.test(char) || (char.codePointAt(0) ?? 0) < 0x20 ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return `${base === '' ? 'note' : base}-${id.slice(0, 8)}.md`;
}
