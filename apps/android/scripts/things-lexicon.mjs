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

// Prints like Biome (line width 100): an array stays on one line when it fits, else one
// term per line, so the generated file passes `pnpm check` as written.
function render(value, indent = '', prefix = 0, comma = 0) {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const inline = `[${value.map((term) => JSON.stringify(term)).join(', ')}]`;
    if (prefix + inline.length + comma <= 100) return inline;
    const next = `${indent}  `;
    return `[\n${value.map((term) => next + JSON.stringify(term)).join(',\n')}\n${indent}]`;
  }
  const next = `${indent}  `;
  const keys = Object.keys(value).sort();
  if (keys.length === 0) return '{}';
  const lines = keys.map((key, index) => {
    const head = `${next}${JSON.stringify(key)}: `;
    return head + render(value[key], next, head.length, index < keys.length - 1 ? 1 : 0);
  });
  return `{\n${lines.join(',\n')}\n${indent}}`;
}

const output = `${render(THINGS_LEXICONS)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {}
  if (current !== output) {
    process.stderr.write(
      'things-lexicon.json is stale: run apps/android/scripts/things-lexicon.mjs\n',
    );
    process.exit(1);
  }
} else {
  writeFileSync(target, output);
  process.stdout.write(`wrote ${target}\n`);
}
