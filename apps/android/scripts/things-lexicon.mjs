#!/usr/bin/env node
// Writes app/src/main/assets/things-lexicon.json from the shared TypeScript lexicons
// (packages/shared/src/lib/things-lexicon.ts), the single source of truth for the
// "Things" classifier. Output is deterministic: object keys are sorted, term order is
// kept (it is the lexicon's own), arrays sit on one line.
//
//   node apps/android/scripts/things-lexicon.mjs          # regenerate
//   node apps/android/scripts/things-lexicon.mjs --check  # fail if the file is stale
//
// Needs Node 24 (it imports the .ts file with native type stripping).

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, '../../../packages/shared/src/lib/things-lexicon.ts');
const target = resolve(here, '../app/src/main/assets/things-lexicon.json');

const { THINGS_LEXICONS } = await import(pathToFileURL(source).href);

function render(value, indent = '') {
  if (Array.isArray(value)) return JSON.stringify(value);
  const next = `${indent}  `;
  const keys = Object.keys(value).sort();
  if (keys.length === 0) return '{}';
  const lines = keys.map((key) => `${next}${JSON.stringify(key)}: ${render(value[key], next)}`);
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

const output = `${render(THINGS_LEXICONS)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {}
  if (current !== output) {
    process.stderr.write('things-lexicon.json is stale: run apps/android/scripts/things-lexicon.mjs\n');
    process.exit(1);
  }
} else {
  writeFileSync(target, output);
  process.stdout.write(`wrote ${target}\n`);
}
