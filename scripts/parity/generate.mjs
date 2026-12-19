#!/usr/bin/env node
/**
 * Regenerates docs/parity/inventory.json and id-map.json from MATRIX.md,
 * ROADMAP.md and the maintained overlay, and refreshes the summary block
 * inside MATRIX.md.
 *
 *   node scripts/parity/generate.mjs                    regenerate
 *   node scripts/parity/generate.mjs --freeze-baseline  also write baseline.json (first run only)
 *   node scripts/parity/generate.mjs --freeze-baseline --force   overwrite an existing baseline
 */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeCounts, renderSummary, replaceSummary } from './lib/counts.mjs';
import {
  BASELINE_FILE,
  buildInventory,
  ID_MAP_FILE,
  INVENTORY_FILE,
  MATRIX_FILE,
} from './lib/inventory.mjs';
import { readJsonIfExists, readText, writeJson } from './lib/util.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Writes JSON, then lets Biome lay it out so `biome ci` accepts the committed file. */
function formatWithBiome(root, files) {
  const bin = resolve(root, 'node_modules/.bin/biome');
  if (!existsSync(bin)) return;
  try {
    execFileSync(bin, ['format', '--write', ...files], { cwd: root, stdio: 'ignore' });
  } catch {
    // A formatting miss is caught by `biome ci`; generation itself succeeded.
  }
}

export function generate(root, { freezeBaseline = false, force = false, log = console.info } = {}) {
  const previousIdMap = readJsonIfExists(`${root}/${ID_MAP_FILE}`, null);
  const { inventory, idMap, warnings } = buildInventory(root, { previousIdMap });
  const written = [];

  writeJson(`${root}/${INVENTORY_FILE}`, inventory);
  writeJson(`${root}/${ID_MAP_FILE}`, idMap);
  written.push(INVENTORY_FILE, ID_MAP_FILE);

  if (freezeBaseline) {
    const path = `${root}/${BASELINE_FILE}`;
    if (existsSync(path) && !force) {
      log(`${BASELINE_FILE} already exists; the baseline is frozen. Use --force to replace it.`);
    } else {
      writeJson(path, {
        version: 1,
        note: 'The original list the verifier compares against. Do not edit; declare removals in overlay.json.',
        frozenFrom: inventory.sources,
        counts: computeCounts(inventory),
        records: inventory.records,
      });
      written.push(BASELINE_FILE);
    }
  }

  const matrixPath = `${root}/${MATRIX_FILE}`;
  const matrix = readText(matrixPath);
  const updated = replaceSummary(matrix, renderSummary(computeCounts(inventory)));
  if (updated === null) {
    warnings.push(
      `${MATRIX_FILE} has no <!-- parity:summary:start --> / <!-- parity:summary:end --> markers; summary not written`,
    );
  } else if (updated !== matrix) {
    writeFileSync(matrixPath, updated);
    written.push(MATRIX_FILE);
  }

  formatWithBiome(
    root,
    written.filter((f) => f.endsWith('.json')),
  );
  for (const w of warnings) log(`warning: ${w}`);
  log(
    `generated ${inventory.records.length} records (${inventory.records.filter((r) => r.kind === 'roadmap').length} roadmap); wrote ${written.join(', ')}`,
  );
  return { inventory, idMap, warnings, written };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootIndex = args.indexOf('--root');
  const root = rootIndex >= 0 ? resolve(args[rootIndex + 1]) : resolve(here, '../..');
  generate(root, {
    freezeBaseline: args.includes('--freeze-baseline'),
    force: args.includes('--force'),
  });
}
