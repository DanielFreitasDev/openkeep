#!/usr/bin/env node
/**
 * Verifies the parity inventory against the repository (see docs/parity/README.md).
 *
 *   node scripts/parity/verify.mjs [--root DIR] [--verbose] [--json]
 *   node scripts/parity/verify.mjs --write-known-issues   record today's waivable gaps as known
 *
 * Exit code 1 when any finding that is not a documented known issue is an error.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatReport, runChecks, WAIVABLE_CHECKS } from './lib/checks.mjs';
import { KNOWN_ISSUES_FILE } from './lib/inventory.mjs';
import { writeJson } from './lib/util.mjs';

const here = dirname(fileURLToPath(import.meta.url));

export function verify(root) {
  return runChecks(root);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const rootIndex = args.indexOf('--root');
  const root = rootIndex >= 0 ? resolve(args[rootIndex + 1]) : resolve(here, '../..');
  const result = runChecks(root);

  if (args.includes('--write-known-issues')) {
    const issues = [...result.errors, ...result.waived]
      .filter((f) => WAIVABLE_CHECKS.has(f.check))
      .map((f) => ({
        uid: f.uid,
        check: f.check,
        reason:
          'Found when the baseline was frozen; fix the record or add its proof, then delete this entry.',
      }))
      .sort((a, b) => `${a.check}|${a.uid}`.localeCompare(`${b.check}|${b.uid}`));
    writeJson(`${root}/${KNOWN_ISSUES_FILE}`, {
      version: 1,
      note: 'Pre-existing marking gaps the verifier tolerates. New gaps still fail. The list only shrinks: fix the record, then delete its entry.',
      issues,
    });
    console.info(`wrote ${issues.length} known issues to ${KNOWN_ISSUES_FILE}`);
    process.exit(0);
  }

  if (args.includes('--json')) {
    console.info(
      JSON.stringify(
        {
          ok: result.ok,
          summary: result.summary,
          counts: result.counts,
          errors: result.errors,
          waived: result.waived,
          warnings: result.warnings,
        },
        null,
        2,
      ),
    );
  } else {
    if (args.includes('--verbose')) {
      for (const w of result.warnings)
        console.info(`warning ${w.check}${w.uid ? ` [${w.uid}]` : ''}: ${w.message}`);
      for (const w of result.waived)
        console.info(`waived  ${w.check}${w.uid ? ` [${w.uid}]` : ''}: ${w.message}`);
    }
    console.info(formatReport(result));
  }
  process.exit(result.ok ? 0 : 1);
}
