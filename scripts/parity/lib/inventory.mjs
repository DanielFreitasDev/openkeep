import { existsSync } from 'node:fs';
import { parseMatrix, parseRoadmap, stripSummary } from './markdown.mjs';
import { classifyDifference, parseEvidence, parseResult, parseTestCell } from './status.mjs';
import { buildTestIndex } from './tests-index.mjs';
import { gitRevision, readJsonIfExists, readText, sha256 } from './util.mjs';

export const MATRIX_FILE = 'docs/parity/MATRIX.md';
export const ROADMAP_FILE = 'docs/ROADMAP.md';
export const OVERLAY_FILE = 'docs/parity/overlay.json';
export const INVENTORY_FILE = 'docs/parity/inventory.json';
export const ID_MAP_FILE = 'docs/parity/id-map.json';
export const BASELINE_FILE = 'docs/parity/baseline.json';
export const KNOWN_ISSUES_FILE = 'docs/parity/known-issues.json';

const ABSENT = new Set(['', '—', '-', '–']);
const clean = (value) => {
  const text = (value ?? '').trim();
  return ABSENT.has(text) ? null : text;
};

function filesOf(cell) {
  return [...(cell ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

/** Turns the parsed Test cell into records, resolving names against the repository's tests. */
function resolveTests(cell, index) {
  const parsed = parseTestCell(cell);
  const tests = parsed.refs.map(({ ref, title }) => {
    const hasExt = /\.(spec|test)\.[a-z]+$/.test(ref);
    const found = [...(hasExt ? index.resolveBasename(ref) : index.resolveStem(ref))].sort(
      (a, b) => Number(b.startsWith('e2e/')) - Number(a.startsWith('e2e/')) || a.localeCompare(b),
    );
    const entry = { ref, file: found[0] ?? null, title };
    if (found.length > 1) entry.candidates = found;
    return entry;
  });
  return {
    tests,
    manualProofs: parsed.manual,
    genericTestClaims: parsed.generic,
    testRaw: parsed.raw || null,
  };
}

function implementationOf({ current, files, visual, functional }) {
  const text = (current ?? '').trim();
  if (/^(not applicable|not offered)/i.test(text)) {
    return { status: 'not-applicable', basis: 'current: not applicable' };
  }
  const states = [visual.status, functional.status].filter((s) => s !== 'na');
  if (states.length > 0 && states.every((s) => s === 'pending' || s === 'blocked')) {
    return { status: 'pending', basis: 'visual and functional are not yet validated' };
  }
  if (files.length > 0) return { status: 'implemented', basis: 'files listed' };
  if (text) return { status: 'implemented', basis: 'current behavior described' };
  return { status: 'unspecified', basis: 'no files or current behavior' };
}

const NA = { status: 'na', qualifier: null, declared: null, raw: null };

function matrixRecord(row, uid, ctx) {
  const c = row.cells;
  const base = {
    uid,
    legacyId: row.legacyId,
    source: {
      file: MATRIX_FILE,
      section: row.section,
      line: row.line,
      revision: ctx.revisions[MATRIX_FILE],
    },
  };
  if (row.layout === 'full') {
    const visual = parseResult(c[11]);
    const functional = parseResult(c[12]);
    const evidence = parseEvidence(c[6]);
    const files = filesOf(c[9]);
    const t = resolveTests(c[10], ctx.index);
    return {
      ...base,
      kind: 'matrix-visual-functional',
      screen: c[1],
      scenario: { precondition: clean(c[2]), action: clean(c[3]) },
      expected: c[4],
      current: c[5],
      priority: clean(c[8]),
      evidenceType: evidence.type,
      evidenceNote: evidence.note,
      evidenceRaw: evidence.raw,
      evidenceRefs: [],
      difference: classifyDifference(c[7], [visual.qualifier, functional.qualifier]),
      implementation: implementationOf({ current: c[5], files, visual, functional }),
      visual,
      functional,
      files,
      ...t,
      overlaps: [],
      notes: null,
    };
  }
  if (row.layout === 'visual-only') {
    const visual = parseResult(c[4]);
    return {
      ...base,
      kind: 'matrix-visual',
      screen: c[1],
      scenario: { precondition: null, action: null },
      expected: c[2],
      current: c[3],
      priority: null,
      evidenceType: null,
      evidenceNote: null,
      evidenceRaw: null,
      evidenceRefs: [],
      difference: classifyDifference('', [visual.qualifier]),
      implementation: implementationOf({ current: c[3], files: [], visual, functional: NA }),
      visual,
      functional: NA,
      files: [],
      tests: [],
      manualProofs: [],
      genericTestClaims: [],
      testRaw: null,
      overlaps: [],
      notes: null,
    };
  }
  if (row.layout === 'wording') {
    const status = (c[4] ?? '').trim().toLowerCase();
    const pinned = status === 'fixed' ? row.intro.match(/`([^`]+\.test\.[a-z]+)`/)?.[1] : null;
    const t = resolveTests(pinned ? `\`${pinned.split('/').pop()}\`` : '', ctx.index);
    return {
      ...base,
      kind: 'wording',
      screen: c[1],
      scenario: { precondition: null, action: null },
      expected: c[2],
      current: c[3],
      priority: null,
      evidenceType: status === 'fixed' ? 'observed' : null,
      evidenceNote:
        status === 'fixed' ? 'section intro: read from the English-switched test account' : null,
      evidenceRaw: null,
      evidenceRefs: [],
      difference: classifyDifference('', []),
      implementation: {
        status: status === 'fixed' ? 'implemented' : 'declared-deviation',
        basis: `wording status: ${status}`,
      },
      visual: NA,
      functional: NA,
      wording: { status, raw: c[4] },
      files: [],
      ...t,
      overlaps: [],
      notes: pinned ? `Pinned in ${pinned} (section intro).` : null,
    };
  }
  if (row.layout === 'bug') {
    const t = resolveTests(c[4], ctx.index);
    return {
      ...base,
      kind: 'bug',
      screen: c[1],
      scenario: { precondition: null, action: null },
      expected: null,
      current: `Fix: ${c[3]}`,
      priority: null,
      evidenceType: null,
      evidenceNote: null,
      evidenceRaw: null,
      evidenceRefs: [],
      difference: classifyDifference('', []),
      implementation: { status: 'implemented', basis: 'bug recorded as fixed' },
      visual: NA,
      functional: NA,
      files: [],
      ...t,
      overlaps: [],
      notes: `Cause: ${c[2]}`,
    };
  }
  // extras-gating
  const t = resolveTests(c[4], ctx.index);
  return {
    ...base,
    kind: 'extras-gating',
    screen: c[1],
    scenario: { precondition: 'OpenKeep extras off', action: null },
    expected: c[2],
    current: c[3],
    priority: null,
    evidenceType: null,
    evidenceNote: null,
    evidenceRaw: null,
    evidenceRefs: [],
    difference: classifyDifference('', []),
    implementation: { status: 'implemented', basis: 'gating recorded' },
    visual: NA,
    functional: NA,
    files: [],
    ...t,
    overlaps: [],
    notes: null,
  };
}

/** Roadmap uids stay put: R01–R25 for the open ones at the first run, RD01.. for the done ones. */
function assignRoadmapUids(items, previous, pinned) {
  const known = { ...(previous ?? {}), ...(pinned ?? {}) };
  const used = new Set(Object.values(known));
  const slugs = {};
  let nextOpen = 1;
  let nextDone = 1;
  const take = (prefix, width, counter) => {
    let n = counter();
    while (used.has(`${prefix}${String(n).padStart(width, '0')}`)) n = counter();
    return `${prefix}${String(n).padStart(width, '0')}`;
  };
  const seen = new Map();
  for (const item of items) {
    const count = (seen.get(item.slug) ?? 0) + 1;
    seen.set(item.slug, count);
    const key = count === 1 ? item.slug : `${item.slug}-${count}`;
    item.key = key;
    if (known[key]) {
      slugs[key] = known[key];
      continue;
    }
    const uid = item.checked ? take('RD', 2, () => nextDone++) : take('R', 2, () => nextOpen++);
    used.add(uid);
    slugs[key] = uid;
  }
  return slugs;
}

function roadmapRecord(item, uid, ctx) {
  const t = item.checked
    ? resolveTests(
        [...item.body.join(' ').matchAll(/`((?:[\w./-]+\/)?[\w.-]+\.(?:spec|test)\.[a-z]+)`/g)]
          .map((m) => `\`${m[1].split('/').pop()}\``)
          .join(', '),
        ctx.index,
      )
    : { tests: [], manualProofs: [], genericTestClaims: [], testRaw: null };
  return {
    uid,
    legacyId: null,
    kind: 'roadmap',
    screen: item.section,
    source: {
      file: ROADMAP_FILE,
      section: item.section,
      line: item.line,
      revision: ctx.revisions[ROADMAP_FILE],
    },
    scenario: { precondition: null, action: null },
    expected: item.title,
    current: item.checked ? `Done${item.doneDate ? ` on ${item.doneDate}` : ''}` : 'Open',
    priority: null,
    evidenceType: 'documented',
    evidenceNote: 'docs/ROADMAP.md',
    evidenceRaw: null,
    evidenceRefs: [],
    difference: classifyDifference('', []),
    implementation: item.checked
      ? { status: 'implemented', basis: 'roadmap box ticked' }
      : { status: 'pending', basis: 'roadmap box open' },
    visual: NA,
    functional: NA,
    roadmap: {
      status: item.checked ? 'done' : 'open',
      title: item.title,
      lineText: item.lineText,
      impact: item.impact,
      effort: item.effort,
      doneDate: item.doneDate,
    },
    files: [],
    ...t,
    overlaps: [],
    notes: null,
  };
}

const APPEND_KEYS = new Set(['tests', 'evidenceRefs', 'manualProofs']);

function applyPatch(record, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (APPEND_KEYS.has(key)) {
      const merged = [...(record[key] ?? [])];
      for (const entry of value) {
        if (!merged.some((m) => JSON.stringify(m) === JSON.stringify(entry))) merged.push(entry);
      }
      record[key] = merged;
    } else if (value && typeof value === 'object' && !Array.isArray(value) && record[key]) {
      record[key] = { ...record[key], ...value };
    } else record[key] = value;
  }
}

/**
 * Builds the inventory, the id map and the warnings from the sources alone:
 * MATRIX.md, ROADMAP.md, the overlay of maintained fields and the previous id
 * map (roadmap uids must not move). Pure with respect to the working tree
 * apart from reading it.
 */
export function buildInventory(root, { previousIdMap = null } = {}) {
  const matrixText = readText(`${root}/${MATRIX_FILE}`);
  const roadmapText = readText(`${root}/${ROADMAP_FILE}`);
  const overlay = readJsonIfExists(`${root}/${OVERLAY_FILE}`, {}) ?? {};
  const index = buildTestIndex(root);
  const revisions = {
    [MATRIX_FILE]: gitRevision(root, MATRIX_FILE),
    [ROADMAP_FILE]: gitRevision(root, ROADMAP_FILE),
  };
  const ctx = { index, revisions };
  const warnings = [];

  const rows = parseMatrix(matrixText);
  const legacyCount = new Map();
  for (const row of rows) legacyCount.set(row.legacyId, (legacyCount.get(row.legacyId) ?? 0) + 1);

  const records = [];
  for (const row of rows) {
    let uid = row.anchor ?? row.legacyId;
    if (!row.anchor && legacyCount.get(row.legacyId) > 1) {
      uid = `${row.legacyId}.${row.sectionSlug}`;
      warnings.push(
        `${MATRIX_FILE}:${row.line} ${row.legacyId} appears more than once; add <a id="${uid}"></a> to the ID cell`,
      );
    }
    records.push(matrixRecord(row, uid, ctx));
  }

  const items = parseRoadmap(roadmapText);
  const slugToUid = assignRoadmapUids(items, previousIdMap?.roadmapSlugs, overlay.roadmapUids);
  for (const item of items) records.push(roadmapRecord(item, slugToUid[item.key], ctx));

  for (const addition of overlay.additions ?? []) {
    records.push({
      legacyId: null,
      kind: 'extra',
      screen: null,
      scenario: { precondition: null, action: null },
      expected: null,
      current: null,
      priority: null,
      evidenceType: null,
      evidenceNote: null,
      evidenceRaw: null,
      evidenceRefs: [],
      difference: classifyDifference('', []),
      implementation: { status: 'unspecified', basis: 'added in overlay' },
      visual: NA,
      functional: NA,
      files: [],
      tests: [],
      manualProofs: [],
      genericTestClaims: [],
      testRaw: null,
      overlaps: [],
      notes: null,
      ...addition,
      source: {
        file: OVERLAY_FILE,
        section: 'additions',
        line: null,
        revision: null,
        ...addition.source,
      },
    });
  }

  const byUid = new Map();
  for (const record of records) if (!byUid.has(record.uid)) byUid.set(record.uid, record);

  for (const [uid, patch] of Object.entries(overlay.patches ?? {})) {
    const target = byUid.get(uid);
    if (!target) warnings.push(`${OVERLAY_FILE}: patch for unknown uid ${uid}`);
    else applyPatch(target, patch);
  }
  for (const link of overlay.overlaps ?? []) {
    const roadmap = byUid.get(link.roadmap);
    if (!roadmap)
      warnings.push(`${OVERLAY_FILE}: overlap names unknown roadmap uid ${link.roadmap}`);
    for (const matrixUid of link.matrix ?? []) {
      const matrix = byUid.get(matrixUid);
      if (!matrix) {
        warnings.push(`${OVERLAY_FILE}: overlap names unknown matrix uid ${matrixUid}`);
        continue;
      }
      if (roadmap) {
        if (!roadmap.overlaps.includes(matrixUid)) roadmap.overlaps.push(matrixUid);
        if (!matrix.overlaps.includes(roadmap.uid)) matrix.overlaps.push(roadmap.uid);
      }
    }
  }

  const legacy = {};
  for (const record of records) {
    if (record.source.file !== MATRIX_FILE) continue;
    legacy[record.legacyId] = [
      ...(legacy[record.legacyId] ?? []),
      { uid: record.uid, section: record.source.section, line: record.source.line },
    ];
  }
  const idMap = {
    version: 1,
    note: 'Legacy matrix IDs (several can share one) and roadmap uids. Generated by scripts/parity/generate.mjs; roadmapSlugs keeps roadmap uids stable.',
    legacy: Object.fromEntries(
      Object.entries(legacy).map(([id, entries]) => [
        id,
        { ambiguous: entries.length > 1, uids: entries },
      ]),
    ),
    roadmapSlugs: slugToUid,
  };

  const sources = {
    [MATRIX_FILE]: { sha256: sha256(stripSummary(matrixText)), revision: revisions[MATRIX_FILE] },
    [ROADMAP_FILE]: { sha256: sha256(roadmapText), revision: revisions[ROADMAP_FILE] },
  };
  if (existsSync(`${root}/${OVERLAY_FILE}`)) {
    sources[OVERLAY_FILE] = { sha256: sha256(readText(`${root}/${OVERLAY_FILE}`)), revision: null };
  }
  const inventory = {
    version: 1,
    generator: 'scripts/parity/generate.mjs',
    sources,
    removed: overlay.removed ?? [],
    records,
  };
  return { inventory, idMap, warnings };
}

/** Drops fields that legitimately differ between a generation and its commit. */
export function withoutVolatile(value) {
  if (Array.isArray(value)) return value.map(withoutVolatile);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) {
      if (key === 'revision') continue;
      out[key] = withoutVolatile(inner);
    }
    return out;
  }
  return value;
}
