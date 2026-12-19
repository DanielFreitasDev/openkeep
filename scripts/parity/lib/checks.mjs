import { existsSync } from 'node:fs';
import { computeCounts, currentSummary, renderSummary } from './counts.mjs';
import {
  BASELINE_FILE,
  buildInventory,
  ID_MAP_FILE,
  INVENTORY_FILE,
  KNOWN_ISSUES_FILE,
  MATRIX_FILE,
  OVERLAY_FILE,
  ROADMAP_FILE,
  withoutVolatile,
} from './inventory.mjs';
import { parseRoadmap, stripSummary } from './markdown.mjs';
import { buildTestIndex } from './tests-index.mjs';
import { readJson, readJsonIfExists, readText, sha256 } from './util.mjs';

/** Checks that say a record's marking (status, evidence, proof) cannot be trusted. */
export const MARKING_CHECKS = new Set([
  'validated-no-evidence',
  'validated-no-test',
  'status-unknown',
  'contradiction-difference',
  'contradiction-implementation',
  'contradiction-not-applicable',
]);

/** Checks a known-issues entry may waive: pre-existing gaps in proof, never broken references. */
export const WAIVABLE_CHECKS = new Set([
  ...MARKING_CHECKS,
  'overlap-missing-proof',
  'overlap-conflict',
]);

const isValidated = (result) => result?.status === 'validated';
const automated = (record) => (record.tests ?? []).filter((t) => t.file);

/** Every finding the checks can produce; `severity` decides whether it fails the run. */
function checkRecord(record, index, add) {
  const uid = record.uid;
  const visual = record.visual ?? { status: 'na' };
  const functional = record.functional ?? { status: 'na' };
  const validated = isValidated(visual) || isValidated(functional);

  for (const [name, result] of [
    ['visual', visual],
    ['functional', functional],
  ]) {
    if (result.status === 'unknown') {
      add('status-unknown', uid, `${name} status "${result.raw}" is not one of the known words`);
    }
  }

  if (validated) {
    if (!['observed', 'documented', 'inferred'].includes(record.evidenceType)) {
      add(
        'validated-no-evidence',
        uid,
        `marked validated but evidence is ${record.evidenceType ?? 'not stated'}`,
      );
    } else if (record.evidenceType === 'inferred') {
      add('inferred-validated', uid, 'validated on inferred evidence only', 'warning');
    }
    const hasAutomated = automated(record).length > 0;
    const hasAny =
      hasAutomated ||
      (record.tests ?? []).length > 0 ||
      (record.manualProofs ?? []).length > 0 ||
      (record.genericTestClaims ?? []).length > 0;
    if (!hasAny) add('validated-no-test', uid, 'marked validated but no test or proof is cited');
    else if (!hasAutomated) {
      add(
        'untraceable-test',
        uid,
        `validated; no test file is named (${(record.testRaw ?? '').trim() || 'manual proof'})`,
        'warning',
      );
    }
    if (
      isValidated(functional) &&
      !hasAutomated &&
      (record.genericTestClaims ?? []).length === 0 &&
      hasAny
    ) {
      add(
        'functional-without-functional-test',
        uid,
        'functional validated by a manual proof only',
        'warning',
      );
    }
  }

  const difference = record.difference ?? { kind: 'none' };
  if (
    isValidated(visual) &&
    isValidated(functional) &&
    difference.kind === 'undeclared' &&
    !difference.declared
  ) {
    add(
      'contradiction-difference',
      uid,
      `visual and functional validated, yet Difference is undeclared: "${difference.text}"`,
    );
  }
  const implementation = record.implementation?.status;
  if (validated && implementation === 'pending') {
    add('contradiction-implementation', uid, 'validated while the implementation is pending');
  }
  if (validated && implementation === 'not-applicable' && !difference.declared) {
    const declared = [visual, functional].some((r) => r.declared);
    if (!declared) {
      add('contradiction-not-applicable', uid, 'validated although the behavior is not applicable');
    }
  }
  if (record.kind === 'roadmap') {
    const done = record.roadmap?.status === 'done';
    if (done !== (implementation === 'implemented')) {
      add(
        'contradiction-implementation',
        uid,
        `roadmap is ${record.roadmap?.status} but implementation is ${implementation}`,
      );
    }
  }

  for (const test of record.tests ?? []) {
    if (!test.file || !index.has(test.file)) {
      add('test-file-missing', uid, `test file not found: ${test.file ?? test.ref}`);
    } else if (test.title && !index.hasTitle(test.file, test.title)) {
      add('test-title-missing', uid, `no test titled "${test.title}" in ${test.file}`);
    }
  }
}

function checkOverlaps(records, byUid, add) {
  const pairs = new Map();
  for (const record of records) {
    for (const other of record.overlaps ?? []) {
      const target = byUid.get(other);
      if (!target) {
        add('overlap-dangling', record.uid, `overlap names unknown record ${other}`);
        continue;
      }
      if (!(target.overlaps ?? []).includes(record.uid)) {
        add('overlap-asymmetric', record.uid, `${other} does not list ${record.uid} back`);
      }
      const [r, m] = record.kind === 'roadmap' ? [record, target] : [target, record];
      if (r.kind === 'roadmap' && m.kind !== 'roadmap') pairs.set(`${r.uid}|${m.uid}`, { r, m });
    }
  }
  let withBothProofs = 0;
  for (const { r, m } of pairs.values()) {
    let both = true;
    if (r.roadmap?.status === 'done' && automated(r).length === 0) {
      both = false;
      add(
        'overlap-missing-proof',
        r.uid,
        `done in the roadmap and overlaps ${m.uid}, but cites no test of its own`,
      );
    }
    if (automated(m).length === 0) {
      both = false;
      add('overlap-missing-proof', m.uid, `overlaps roadmap ${r.uid}, but cites no test file`);
    }
    if (r.roadmap?.status === 'open' && (isValidated(m.visual) || isValidated(m.functional))) {
      both = false;
      add('overlap-conflict', r.uid, `roadmap item is open while ${m.uid} is validated`);
    }
    if (both) withBothProofs++;
  }
  return { pairs: pairs.size, withBothProofs };
}

/**
 * Runs every check against the repository at `root`. Returns the findings,
 * the separate counts and the known-issue bookkeeping; the caller decides how
 * to print them and what the exit code is.
 */
export function runChecks(root) {
  const findings = [];
  const add = (check, uid, message, severity = 'error') =>
    findings.push({ check, uid, message, severity });
  const at = (file) => `${root}/${file}`;

  for (const file of [INVENTORY_FILE, BASELINE_FILE, ID_MAP_FILE, MATRIX_FILE, ROADMAP_FILE]) {
    if (!existsSync(at(file))) {
      add('missing-file', null, `${file} does not exist; run pnpm parity:generate`);
    }
  }
  if (findings.some((f) => f.check === 'missing-file')) {
    return finish(findings, null, null, { pairs: 0, withBothProofs: 0 }, null, []);
  }

  const inventory = readJson(at(INVENTORY_FILE));
  const baseline = readJson(at(BASELINE_FILE));
  const idMap = readJson(at(ID_MAP_FILE));
  const known = readJsonIfExists(at(KNOWN_ISSUES_FILE), { issues: [] });
  const index = buildTestIndex(root);
  const records = inventory.records ?? [];

  // Duplicated uids.
  const seen = new Map();
  for (const record of records) seen.set(record.uid, (seen.get(record.uid) ?? 0) + 1);
  for (const [uid, count] of seen) {
    if (count > 1) add('duplicate-uid', uid, `uid appears ${count} times in the inventory`);
  }
  const byUid = new Map();
  for (const record of records) if (!byUid.has(record.uid)) byUid.set(record.uid, record);

  // Baseline records must still be there, or be removed on purpose with a reason.
  const removed = new Map();
  for (const entry of inventory.removed ?? []) {
    if (!entry.reason || String(entry.reason).trim() === '') {
      add('removed-no-reason', entry.uid, 'removed record has no reason');
    }
    if (byUid.has(entry.uid))
      add('removed-but-present', entry.uid, 'listed as removed but still in the inventory');
    removed.set(entry.uid, entry);
  }
  const baselineUids = new Set();
  for (const record of baseline.records ?? []) {
    if (baselineUids.has(record.uid))
      add('duplicate-uid', record.uid, 'uid appears twice in the baseline');
    baselineUids.add(record.uid);
    if (!byUid.has(record.uid) && !removed.has(record.uid)) {
      add(
        'baseline-missing',
        record.uid,
        'in the baseline, missing from the inventory, and not declared removed',
      );
    }
  }
  for (const entry of inventory.removed ?? []) {
    if (!baselineUids.has(entry.uid)) {
      add('removed-unknown', entry.uid, 'declared removed but never in the baseline', 'warning');
    }
  }

  for (const record of records) checkRecord(record, index, add);

  // Roadmap checkboxes against the inventory.
  const boxes = parseRoadmap(readText(at(ROADMAP_FILE)));
  const roadmapRecords = records.filter((r) => r.kind === 'roadmap');
  if (boxes.length !== roadmapRecords.length) {
    add(
      'roadmap-count',
      null,
      `ROADMAP.md has ${boxes.length} checkboxes, the inventory ${roadmapRecords.length} roadmap records`,
    );
  }
  const boxByText = new Map(boxes.map((b) => [b.lineText, b]));
  for (const record of roadmapRecords) {
    const box = boxByText.get(record.roadmap?.lineText);
    if (!box) {
      add(
        'roadmap-state',
        record.uid,
        `line text not found in ROADMAP.md: ${record.roadmap?.lineText}`,
      );
    } else if (box.checked !== (record.roadmap.status === 'done')) {
      add(
        'roadmap-state',
        record.uid,
        `ROADMAP.md says ${box.checked ? 'done' : 'open'}, the inventory says ${record.roadmap.status}`,
      );
    }
  }

  const overlapStats = checkOverlaps(records, byUid, add);

  // The id map must resolve every legacy id to a record that exists.
  for (const [legacyId, entry] of Object.entries(idMap.legacy ?? {})) {
    for (const { uid } of entry.uids ?? []) {
      if (!byUid.has(uid) && !removed.has(uid)) {
        add(
          'id-map-unresolved',
          uid,
          `legacy id ${legacyId} maps to a uid that is not in the inventory`,
        );
      }
    }
  }
  for (const record of records.filter((r) => r.legacyId)) {
    const hit = idMap.legacy?.[record.legacyId]?.uids?.some((e) => e.uid === record.uid);
    if (!hit)
      add(
        'id-map-unresolved',
        record.uid,
        `legacy id ${record.legacyId} does not resolve to this uid`,
      );
  }

  // Stale generation: the sources changed after the inventory was written.
  const hashes = {
    [MATRIX_FILE]: sha256(stripSummary(readText(at(MATRIX_FILE)))),
    [ROADMAP_FILE]: sha256(readText(at(ROADMAP_FILE))),
  };
  if (existsSync(at(OVERLAY_FILE))) hashes[OVERLAY_FILE] = sha256(readText(at(OVERLAY_FILE)));
  let stale = false;
  for (const [file, hash] of Object.entries(hashes)) {
    if (inventory.sources?.[file]?.sha256 !== hash) {
      stale = true;
      add(
        'stale-inventory',
        null,
        `${file} changed since the inventory was generated; run pnpm parity:generate`,
      );
    }
  }
  const fresh = buildInventory(root, { previousIdMap: idMap });
  if (!stale) {
    const same =
      JSON.stringify(withoutVolatile(fresh.inventory)) ===
      JSON.stringify(withoutVolatile(inventory));
    if (!same) {
      add(
        'stale-inventory',
        null,
        `${INVENTORY_FILE} differs from a fresh generation (edited by hand, or a test file moved); run pnpm parity:generate`,
      );
    }
  }
  if (JSON.stringify(withoutVolatile(fresh.idMap)) !== JSON.stringify(withoutVolatile(idMap))) {
    add(
      'stale-id-map',
      null,
      `${ID_MAP_FILE} differs from a fresh generation; run pnpm parity:generate`,
    );
  }

  // Totals printed in the matrix against totals computed from its rows.
  const printed = currentSummary(readText(at(MATRIX_FILE)));
  const freshCounts = computeCounts(fresh.inventory);
  if (printed === null) {
    add('summary-missing', null, `${MATRIX_FILE} has no summary block to verify`, 'warning');
  } else if (printed !== renderSummary(freshCounts)) {
    add(
      'summary-mismatch',
      null,
      `the summary block in ${MATRIX_FILE} disagrees with the computed totals; run pnpm parity:generate`,
    );
  }

  return finish(
    findings,
    inventory,
    baseline,
    overlapStats,
    known,
    [...removed.keys()],
    computeCounts(inventory),
  );
}

function finish(findings, inventory, baseline, overlaps, known, removedUids, counts = null) {
  const knownKeys = new Map((known?.issues ?? []).map((i) => [`${i.check}|${i.uid}`, i]));
  const errors = [];
  const waived = [];
  const warnings = [];
  const matched = new Set();
  for (const f of findings) {
    if (f.severity === 'warning') {
      warnings.push(f);
      continue;
    }
    const key = `${f.check}|${f.uid}`;
    if (WAIVABLE_CHECKS.has(f.check) && knownKeys.has(key)) {
      waived.push(f);
      matched.add(key);
    } else errors.push(f);
  }
  const resolved = [...knownKeys.values()].filter((i) => !matched.has(`${i.check}|${i.uid}`));
  for (const entry of resolved) {
    warnings.push({
      check: 'known-issue-resolved',
      uid: entry.uid,
      severity: 'warning',
      message: `known issue "${entry.check}" no longer applies; remove it from ${KNOWN_ISSUES_FILE}`,
    });
  }
  for (const entry of knownKeys.values()) {
    if (!WAIVABLE_CHECKS.has(entry.check)) {
      errors.push({
        check: 'known-issue-invalid',
        uid: entry.uid,
        severity: 'error',
        message: `"${entry.check}" cannot be waived`,
      });
    }
  }

  const marking = (f) =>
    MARKING_CHECKS.has(f.check) ||
    f.check === 'overlap-missing-proof' ||
    f.check === 'overlap-conflict';
  const wrongNew = new Set(errors.filter((f) => MARKING_CHECKS.has(f.check)).map((f) => f.uid));
  const wrongKnown = new Set(waived.filter((f) => MARKING_CHECKS.has(f.check)).map((f) => f.uid));
  const records = inventory?.records ?? [];
  const baselineUids = new Set((baseline?.records ?? []).map((r) => r.uid));
  const additions = records.filter((r) => !baselineUids.has(r.uid));
  return {
    findings,
    errors,
    waived,
    warnings,
    counts,
    summary: {
      original: baseline?.records?.length ?? null,
      originalByKind: baseline
        ? {
            matrix: baseline.records.filter((r) => r.source?.file === MATRIX_FILE).length,
            roadmap: baseline.records.filter((r) => r.kind === 'roadmap').length,
          }
        : null,
      additions: additions.length,
      removed: removedUids.filter((u) => baselineUids.has(u)).length,
      wronglyMarked: {
        total: new Set([...wrongNew, ...wrongKnown]).size,
        new: wrongNew.size,
        known: wrongKnown.size,
      },
      overlaps,
      marking: findings.filter(marking).length,
    },
    ok: errors.length === 0,
  };
}

export function formatReport(result) {
  const lines = [];
  const { summary, counts } = result;
  const byCheck = (list) => {
    const out = {};
    for (const f of list) out[f.check] = (out[f.check] ?? 0) + 1;
    return Object.entries(out)
      .sort()
      .map(([k, n]) => `${k} ${n}`)
      .join(', ');
  };
  for (const f of result.errors)
    lines.push(`error   ${f.check}${f.uid ? ` [${f.uid}]` : ''}: ${f.message}`);
  if (result.warnings.length > 0)
    lines.push(`warnings: ${byCheck(result.warnings)} (run with --verbose to list)`);
  lines.push('');
  if (summary.original !== null) {
    lines.push(
      `Original total (baseline): ${summary.original} (matrix ${summary.originalByKind.matrix}, roadmap ${summary.originalByKind.roadmap})`,
    );
    lines.push(`Additions since the baseline: ${summary.additions}`);
    lines.push(`Removed on purpose (with reason): ${summary.removed}`);
    lines.push(
      `Wrongly marked: ${summary.wronglyMarked.total} records (${summary.wronglyMarked.known} known in ${KNOWN_ISSUES_FILE}, ${summary.wronglyMarked.new} new)`,
    );
    lines.push(
      `Overlaps (roadmap item also a matrix row, counted in both): ${summary.overlaps.pairs} pairs, ${summary.overlaps.withBothProofs} with both proofs, ${summary.overlaps.pairs - summary.overlaps.withBothProofs} missing one`,
    );
  }
  if (counts) {
    lines.push('');
    lines.push(
      `Roadmap: ${counts.roadmap.total} (done ${counts.roadmap.done}, open ${counts.roadmap.open})`,
    );
    lines.push(
      `Tests: ${counts.tests.distinctTestFiles} distinct files; records with a test file ${counts.tests.withAutomatedTest}, manual proof only ${counts.tests.manualProofOnly}, generic claim only ${counts.tests.genericClaimOnly}, none ${counts.tests.noTestAtAll}`,
    );
    lines.push(
      `Texts: ${counts.texts.total} (fixed ${counts.texts.fixed}, deliberate ${counts.texts.deliberate}, pinned by a test file ${counts.texts.pinnedByTest})`,
    );
    const v = counts.visual;
    const f = counts.functional;
    lines.push(
      `Visual parity: ${v.rows} (validated ${v.validated}, partial ${v.partial}, pending ${v.pending}, divergent ${v.divergent}, blocked ${v.blocked}, not stated ${v.na})`,
    );
    lines.push(
      `Functional parity: ${f.rows} (validated ${f.validated}, partial ${f.partial}, pending ${f.pending}, divergent ${f.divergent}, blocked ${f.blocked}, not stated ${f.na})`,
    );
  }
  lines.push('');
  if (result.waived.length > 0)
    lines.push(
      `Waived by ${KNOWN_ISSUES_FILE}: ${result.waived.length} (${byCheck(result.waived)})`,
    );
  lines.push(
    result.ok ? 'parity:verify OK' : `parity:verify FAILED: ${result.errors.length} error(s)`,
  );
  return lines.join('\n');
}
