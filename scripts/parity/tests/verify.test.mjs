import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { after, describe, test } from 'node:test';
import { generate } from '../generate.mjs';
import { formatReport } from '../lib/checks.mjs';
import {
  buildFixture,
  checksOf,
  cleanup,
  ROADMAP_TEXT,
  regenerate,
  row,
  verifyRoot,
  write,
} from './fixture.mjs';

const roots = [];
const fixture = (opts) => {
  const root = buildFixture(opts);
  roots.push(root);
  return root;
};
after(() => {
  for (const root of roots) cleanup(root);
});

const matrixPath = (root) => `${root}/docs/parity/MATRIX.md`;
const edit = (path, from, to) => {
  const text = readFileSync(path, 'utf8');
  assert.ok(text.includes(from), `fixture text not found: ${from}`);
  writeFileSync(path, text.replace(from, to));
};

describe('verify: a clean fixture', () => {
  test('passes with no errors and prints the separate counts', () => {
    const root = fixture();
    const result = verifyRoot(root);
    assert.deepEqual(result.errors, []);
    assert.equal(result.ok, true);
    // Two matrix rows, one wording row, one bug row, three roadmap boxes.
    assert.equal(result.summary.original, 2 + 1 + 1 + 3);
    assert.equal(result.summary.additions, 0);
    assert.deepEqual(result.counts.roadmap, { total: 3, done: 1, open: 2 });
    const report = formatReport(result);
    for (const label of [
      'Original total',
      'Additions',
      'Wrongly marked',
      'Overlaps',
      'Roadmap:',
      'Tests:',
      'Texts:',
      'Visual parity:',
      'Functional parity:',
    ]) {
      assert.match(report, new RegExp(label));
    }
  });

  test('regenerating twice changes nothing', () => {
    const root = fixture();
    const before = readFileSync(`${root}/docs/parity/inventory.json`, 'utf8');
    regenerate(root);
    assert.equal(readFileSync(`${root}/docs/parity/inventory.json`, 'utf8'), before);
  });
});

describe('verify: each check fails on its own fixture', () => {
  test('duplicated uids', () => {
    const root = fixture({ rows: [row('SHELL-01'), row('SHELL-01')] });
    assert.deepEqual(checksOf(verifyRoot(root)), ['duplicate-uid']);
  });

  test('a baseline record missing without a removed record', () => {
    const root = fixture();
    edit(matrixPath(root), `${row('SHELL-02')}\n`, '');
    regenerate(root);
    assert.deepEqual(checksOf(verifyRoot(root)), ['baseline-missing']);
  });

  test('a removed record needs a reason, and then passes', () => {
    const root = fixture();
    edit(matrixPath(root), `${row('SHELL-02')}\n`, '');
    write(
      root,
      'docs/parity/overlay.json',
      JSON.stringify({ removed: [{ uid: 'SHELL-02', reason: '' }] }),
    );
    regenerate(root);
    assert.deepEqual(checksOf(verifyRoot(root)), ['removed-no-reason']);
    write(
      root,
      'docs/parity/overlay.json',
      JSON.stringify({ removed: [{ uid: 'SHELL-02', reason: 'Merged into SHELL-01' }] }),
    );
    regenerate(root);
    const result = verifyRoot(root);
    assert.deepEqual(result.errors, []);
    assert.equal(result.summary.removed, 1);
  });

  test('validated without evidence', () => {
    const root = fixture({ rows: [row('SHELL-01', { evidence: 'unverified' })] });
    assert.deepEqual(checksOf(verifyRoot(root)), ['validated-no-evidence']);
  });

  test('validated without a test', () => {
    const root = fixture({ rows: [row('SHELL-01', { test: '—' })] });
    assert.deepEqual(checksOf(verifyRoot(root)), ['validated-no-test']);
  });

  test('a manual pixel proof is a proof, a generic claim is a warning', () => {
    const root = fixture({
      rows: [row('SHELL-01', { test: 'pixel diff' }), row('SHELL-02', { test: 'e2e' })],
    });
    const result = verifyRoot(root);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.some((w) => w.check === 'untraceable-test' && w.uid === 'SHELL-02'));
  });

  test('a referenced test file that does not exist', () => {
    const root = fixture({ rows: [row('SHELL-01', { test: '`missing.spec.ts`' })] });
    assert.deepEqual(checksOf(verifyRoot(root)), ['test-file-missing']);
  });

  test('a referenced test title that does not exist', () => {
    const root = fixture({ rows: [row('SHELL-01', { test: '`sample.spec.ts` "no such title"' })] });
    assert.deepEqual(checksOf(verifyRoot(root)), ['test-title-missing']);
  });

  test('a referenced test title that does exist passes, whole or under its describe', () => {
    const root = fixture({
      rows: [row('SHELL-01', { test: '`sample.spec.ts` "second flow works"' })],
    });
    assert.deepEqual(verifyRoot(root).errors, []);
  });

  test('validated with an undeclared difference', () => {
    const root = fixture({
      rows: [row('SHELL-01', { difference: 'The wordmark has another font' })],
    });
    assert.deepEqual(checksOf(verifyRoot(root)), ['contradiction-difference']);
  });

  test('a declared difference (brand, integration, exclusion) is not a contradiction', () => {
    const root = fixture({
      rows: [
        row('SHELL-01', { difference: 'The wordmark has another font — brand' }),
        row('SHELL-02', {
          difference: 'Google apps launcher absent',
          visual: 'validated (integration)',
        }),
      ],
    });
    assert.deepEqual(verifyRoot(root).errors, []);
  });

  test('functional validated while the implementation is pending', () => {
    const root = fixture({
      overlay: {
        patches: { 'SHELL-01': { implementation: { status: 'pending', basis: 'test' } } },
      },
    });
    assert.deepEqual(checksOf(verifyRoot(root)), ['contradiction-implementation']);
  });

  test('a summary block that disagrees with the computed totals', () => {
    const root = fixture();
    edit(matrixPath(root), '| Roadmap |   3 |', '| Roadmap |  99 |');
    assert.deepEqual(checksOf(verifyRoot(root)), ['summary-mismatch']);
  });

  test('a roadmap checkbox that disagrees with the inventory', () => {
    const root = fixture();
    const path = `${root}/docs/parity/inventory.json`;
    const inventory = JSON.parse(readFileSync(path, 'utf8'));
    const record = inventory.records.find((r) => r.roadmap?.title === 'Offline media');
    record.roadmap.status = 'done';
    record.implementation = { status: 'implemented', basis: 'hand edit' };
    writeFileSync(path, JSON.stringify(inventory));
    const checks = checksOf(verifyRoot(root));
    assert.ok(checks.includes('roadmap-state'), checks.join());
  });

  test('a roadmap checkbox ticked after the inventory was generated', () => {
    const root = fixture();
    edit(`${root}/docs/ROADMAP.md`, '- [ ] **Offline media**', '- [x] **Offline media**');
    const checks = checksOf(verifyRoot(root));
    assert.ok(checks.includes('roadmap-state'), checks.join());
    assert.ok(checks.includes('stale-inventory'), checks.join());
  });

  test('a roadmap checkbox added after generation changes the count', () => {
    const root = fixture();
    write(
      root,
      'docs/ROADMAP.md',
      `${ROADMAP_TEXT}- [ ] **Brand new item** *(impact low · effort S)*\n`,
    );
    const checks = checksOf(verifyRoot(root));
    assert.ok(checks.includes('roadmap-count'), checks.join());
  });

  test('an inventory that was not regenerated after MATRIX.md changed', () => {
    const root = fixture();
    edit(matrixPath(root), 'Header | — | Load | 64px bar', 'Header | — | Load | 65px bar');
    assert.deepEqual(checksOf(verifyRoot(root)), ['stale-inventory']);
    regenerate(root);
    assert.deepEqual(verifyRoot(root).errors, []);
  });

  test('an inventory edited by hand', () => {
    const root = fixture();
    const path = `${root}/docs/parity/inventory.json`;
    const inventory = JSON.parse(readFileSync(path, 'utf8'));
    inventory.records[0].notes = 'hand edit';
    writeFileSync(path, JSON.stringify(inventory));
    assert.deepEqual(checksOf(verifyRoot(root)), ['stale-inventory']);
  });

  test('an overlap needs both proofs', () => {
    const overlay = { overlaps: [{ roadmap: 'RD01', matrix: ['SHELL-01'], basis: 'test' }] };
    const root = fixture({ overlay });
    const result = verifyRoot(root);
    assert.deepEqual(checksOf(result), ['overlap-missing-proof']);
    assert.equal(result.summary.overlaps.pairs, 1);
    assert.equal(result.summary.overlaps.withBothProofs, 0);
    write(
      root,
      'docs/parity/overlay.json',
      JSON.stringify({
        ...overlay,
        patches: {
          RD01: {
            tests: [{ ref: 'sample.spec.ts', file: 'e2e/tests/sample.spec.ts', title: null }],
          },
        },
      }),
    );
    regenerate(root);
    const fixed = verifyRoot(root);
    assert.deepEqual(fixed.errors, []);
    assert.equal(fixed.summary.overlaps.withBothProofs, 1);
  });

  test('an open roadmap item overlapping a validated row conflicts', () => {
    const root = fixture({
      overlay: { overlaps: [{ roadmap: 'R01', matrix: ['SHELL-01'], basis: 'test' }] },
    });
    assert.ok(checksOf(verifyRoot(root)).includes('overlap-conflict'));
  });

  test('a dangling overlap and an unknown legacy id', () => {
    const root = fixture();
    const path = `${root}/docs/parity/inventory.json`;
    const inventory = JSON.parse(readFileSync(path, 'utf8'));
    inventory.records[0].overlaps = ['NOPE-01'];
    writeFileSync(path, JSON.stringify(inventory));
    assert.ok(checksOf(verifyRoot(root)).includes('overlap-dangling'));
  });
});

describe('verify: known issues', () => {
  const brokenRows = [row('SHELL-01', { test: '—' }), row('SHELL-02')];

  test('a documented marking gap is waived and counted; a new one still fails', () => {
    const root = fixture({ rows: brokenRows });
    write(
      root,
      'docs/parity/known-issues.json',
      JSON.stringify({ issues: [{ uid: 'SHELL-01', check: 'validated-no-test', reason: 'old' }] }),
    );
    const result = verifyRoot(root);
    assert.deepEqual(result.errors, []);
    assert.equal(result.waived.length, 1);
    assert.deepEqual(result.summary.wronglyMarked, { total: 1, new: 0, known: 1 });
    edit(matrixPath(root), `${row('SHELL-02')}`, row('SHELL-02', { test: '—' }));
    regenerate(root);
    assert.deepEqual(checksOf(verifyRoot(root)), ['validated-no-test']);
  });

  test('a broken reference cannot be waived', () => {
    const root = fixture({ rows: [row('SHELL-01', { test: '`missing.spec.ts`' })] });
    write(
      root,
      'docs/parity/known-issues.json',
      JSON.stringify({ issues: [{ uid: 'SHELL-01', check: 'test-file-missing', reason: 'old' }] }),
    );
    const checks = checksOf(verifyRoot(root));
    assert.ok(checks.includes('test-file-missing'));
    assert.ok(checks.includes('known-issue-invalid'));
  });

  test('a waiver whose gap was fixed is reported as resolved', () => {
    const root = fixture();
    write(
      root,
      'docs/parity/known-issues.json',
      JSON.stringify({ issues: [{ uid: 'SHELL-01', check: 'validated-no-test', reason: 'old' }] }),
    );
    const result = verifyRoot(root);
    assert.deepEqual(result.errors, []);
    assert.ok(result.warnings.some((w) => w.check === 'known-issue-resolved'));
  });
});

describe('generate: ids', () => {
  test('a legacy id used in two sections gets two uids, both resolvable', () => {
    const root = fixture();
    write(
      root,
      'docs/parity/MATRIX.md',
      readFileSync(matrixPath(root), 'utf8').replace(
        '## English wording',
        `## Second section\n\n| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|\n${row('SHELL-01')}\n\n## English wording`,
      ),
    );
    const { inventory, idMap } = generate(root, { log: () => {} });
    const uids = inventory.records.filter((r) => r.legacyId === 'SHELL-01').map((r) => r.uid);
    assert.deepEqual(uids, ['SHELL-01.shell', 'SHELL-01.second-section']);
    assert.equal(idMap.legacy['SHELL-01'].ambiguous, true);
    assert.deepEqual(
      idMap.legacy['SHELL-01'].uids.map((e) => e.section),
      ['Shell', 'Second section'],
    );
  });

  test('an anchor in the ID cell names the uid', () => {
    const root = fixture({ rows: [row('SHELL-01 <a id="SHELL-01.header"></a>')] });
    const { inventory } = generate(root, { log: () => {} });
    assert.equal(inventory.records[0].uid, 'SHELL-01.header');
    assert.equal(inventory.records[0].legacyId, 'SHELL-01');
  });
});
