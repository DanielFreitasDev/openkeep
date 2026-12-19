import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { generate } from '../generate.mjs';
import { runChecks } from '../lib/checks.mjs';

const HEADER =
  '| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|';

/** A full-layout matrix row. Every field has a clean default; override what the case breaks. */
export function row(id, overrides = {}) {
  const f = {
    screen: 'Header',
    pre: '—',
    action: 'Load',
    expected: '64px bar',
    current: 'Same',
    evidence: 'observed',
    difference: 'none',
    priority: 'P1',
    files: '`shell/TopBar.tsx`',
    test: '`sample.spec.ts`',
    visual: 'validated',
    functional: 'validated',
    ...overrides,
  };
  return `| ${id} | ${f.screen} | ${f.pre} | ${f.action} | ${f.expected} | ${f.current} | ${f.evidence} | ${f.difference} | ${f.priority} | ${f.files} | ${f.test} | ${f.visual} | ${f.functional} |`;
}

export function matrixText(rows = [row('SHELL-01'), row('SHELL-02')], { summary = true } = {}) {
  return [
    '# Matrix',
    '',
    summary ? '<!-- parity:summary:start -->\n<!-- parity:summary:end -->\n' : '',
    '## Shell',
    '',
    HEADER,
    ...rows,
    '',
    '## English wording',
    '',
    'Pinned in `i18n/sample.test.ts`.',
    '',
    '| ID | Where | Keep (en / pt-BR) | Was (OpenKeep en / pt-BR) | Status |',
    '|---|---|---|---|---|',
    '| EN-01 | Colours | Coral | Red | fixed |',
    '',
    '## Bugs found and fixed along the way',
    '',
    '| ID | Bug | Cause | Fix | Test |',
    '|---|---|---|---|---|',
    '| BUG-01 | Scroll lost | Lock | Restore | `sample.spec.ts` "first flow works" |',
    '',
  ].join('\n');
}

export const ROADMAP_TEXT = [
  '# Roadmap',
  '',
  '### 1.2 Robustness',
  '',
  '- [ ] **Offline media** *(impact medium · effort M)*',
  '  Details.',
  '- [x] **Autosave flush** *(impact medium · effort S)* — done on 2026-07-30',
  '- [ ] **Card semantics** *(impact high · effort M)*',
  '',
].join('\n');

const SPEC = `import { test } from '@playwright/test';
test.describe('shell', () => {
  test('first flow works', async () => {});
  test('second flow works', async () => {});
});
`;
const UNIT = `import { it } from 'vitest';
it('pins the wording', () => {});
`;

export function write(root, rel, text) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/** Creates a repository-shaped temp tree, generates the inventory and freezes the baseline. */
export function buildFixture({ rows, overlay, roadmap = ROADMAP_TEXT, summary = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'parity-fixture-'));
  write(root, 'docs/parity/MATRIX.md', matrixText(rows, { summary }));
  write(root, 'docs/ROADMAP.md', roadmap);
  write(root, 'e2e/tests/sample.spec.ts', SPEC);
  write(root, 'apps/web/src/i18n/sample.test.ts', UNIT);
  if (overlay) write(root, 'docs/parity/overlay.json', JSON.stringify(overlay));
  generate(root, { freezeBaseline: true, log: () => {} });
  return root;
}

export function regenerate(root) {
  generate(root, { log: () => {} });
}

export function cleanup(root) {
  rmSync(root, { recursive: true, force: true });
}

export const checksOf = (result) => [...new Set(result.errors.map((e) => e.check))].sort();

export function verifyRoot(root) {
  return runChecks(root);
}
