import { slugify } from './util.mjs';

export const SUMMARY_START = '<!-- parity:summary:start -->';
export const SUMMARY_END = '<!-- parity:summary:end -->';

/** Splits a table row on pipes that are not inside a code span and not escaped. */
export function splitRow(line) {
  const cells = [];
  let current = '';
  let inCode = false;
  const body = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '`') inCode = !inCode;
    if (ch === '\\' && body[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** The generated summary is not source: drop it before hashing or parsing. */
export function stripSummary(text) {
  const start = text.indexOf(SUMMARY_START);
  const end = text.indexOf(SUMMARY_END);
  if (start === -1 || end === -1 || end < start) return text;
  return text.slice(0, start) + SUMMARY_START + text.slice(end);
}

const SECTION_SLUGS = {
  Shell: 'shell',
  'Navigation drawer': 'drawer',
  Typography: 'typography',
  Composer: 'composer',
  'Board and cards': 'board',
  'First mandatory scenario': 's1',
  Editor: 'editor',
  'List ↔ text conversion': 'conversion',
  'Palette and tooltips': 'palette',
  'Composer, checklists, settings and labels': 'batch4',
  'Selection, cards, snackbar, header': 'batch5',
  'Dark theme': 'dark',
  'Narrow windows': 'narrow',
  'Pages and views': 'pages',
  'Keyboard shortcuts': 'keys',
  'English wording': 'wording',
  'Bugs found and fixed along the way': 'bugs',
  'OpenKeep extras gating': 'extras-gating',
  'Reminders and sharing': 'reminders-sharing',
  'Onboarding and notices': 'onboarding',
  'OpenKeep extras switch': 'extras-switch',
};

export function sectionSlug(heading) {
  return SECTION_SLUGS[heading] ?? slugify(heading);
}

/** Header cell names → the field each carries, per table layout. */
function layoutOf(header) {
  const key = header.map((h) => h.toLowerCase()).join('|');
  if (key.startsWith('id|screen|precondition|action|expected (keep)')) return 'full';
  if (key === 'id|screen|expected (keep)|current (openkeep)|visual') return 'visual-only';
  if (key === 'id|where|keep (en / pt-br)|was (openkeep en / pt-br)|status') return 'wording';
  if (key === 'id|bug|cause|fix|test') return 'bug';
  if (key === 'id|feature|default (extras off)|with extras|test') return 'extras-gating';
  return 'unknown';
}

/**
 * Reads every table in MATRIX.md. Each row keeps its source line (1-based),
 * its section heading and the layout it came from. The intro paragraph of a
 * section is kept too: the wording section names its pinning test there.
 */
export function parseMatrix(text) {
  const lines = stripSummary(text).split('\n');
  const rows = [];
  let section = null;
  let sectionLine = 0;
  let intro = [];
  let header = null;
  let layout = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^##\s+(.*)$/);
    if (heading) {
      section = heading[1].trim();
      sectionLine = i + 1;
      intro = [];
      header = null;
      layout = null;
      continue;
    }
    if (!line.startsWith('|')) {
      if (section && !header) intro.push(line);
      continue;
    }
    const cells = splitRow(line);
    if (!header) {
      header = cells;
      layout = layoutOf(cells);
      continue;
    }
    if (/^\|?\s*-{3,}/.test(line)) continue;
    const idCell = cells[0] ?? '';
    const anchor = idCell.match(/<a\s+id="([^"]+)"\s*>\s*<\/a>/);
    const legacyId = idCell.replace(/<a\b[^>]*>\s*<\/a>/g, '').trim();
    rows.push({
      layout,
      section,
      sectionSlug: sectionSlug(section),
      sectionLine,
      intro: intro.join('\n'),
      line: i + 1,
      legacyId,
      anchor: anchor?.[1] ?? null,
      header,
      cells,
    });
  }
  return rows;
}

const BOX = /^(\s*)- \[( |x|X)\]\s+(.*)$/;

/**
 * Every checkbox in ROADMAP.md, with the continuation lines that belong to it
 * (up to the next checkbox or heading).
 */
export function parseRoadmap(text) {
  const lines = text.split('\n');
  const items = [];
  let section = null;
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = line.match(/^(#{2,4})\s+(.*)$/);
    if (heading) {
      current = null;
      section = heading[2].trim();
      continue;
    }
    const box = line.match(BOX);
    if (box) {
      const first = box[3];
      const title = (first.match(/\*\*(.+?)\*\*/)?.[1] ?? first).replace(/⭐\s*/g, '').trim();
      const impact = first.match(/impact\s+(\w+)/i)?.[1] ?? null;
      const effort = first.match(/effort\s+([A-Z](?:\/[A-Z])?)/)?.[1] ?? null;
      const date = first.match(/done on (\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
      current = {
        line: i + 1,
        checked: box[2].toLowerCase() === 'x',
        title,
        slug: slugify(title),
        lineText: line.trim(),
        section,
        impact,
        effort,
        doneDate: date,
        body: [],
      };
      items.push(current);
      continue;
    }
    if (current && /^\s+\S/.test(line)) current.body.push(line.trim());
    else if (current && line.trim() === '' && current.body.length === 0) continue;
    else if (current && !/^\s/.test(line)) current = null;
  }
  return items;
}
