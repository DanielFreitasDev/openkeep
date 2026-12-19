import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function readText(path) {
  return readFileSync(path, 'utf8');
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readJsonIfExists(path, fallback = null) {
  return existsSync(path) ? readJson(path) : fallback;
}

/** Deterministic JSON: keys keep insertion order, two-space indent, trailing newline. */
export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Recursively lists files under `dir` (relative, forward slashes), skipping junk folders. */
export function walk(dir, { skip = ['node_modules', 'dist', '.git', '.turbo', 'coverage'] } = {}) {
  const out = [];
  const visit = (current) => {
    let entries;
    try {
      entries = readdirSync(current);
    } catch {
      return;
    }
    for (const name of entries.sort()) {
      if (skip.includes(name)) continue;
      const full = join(current, name);
      const stat = statSync(full);
      if (stat.isDirectory()) visit(full);
      else out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  visit(dir);
  return out;
}

/**
 * The commit the committed version of a file comes from (the last one that
 * touched it). Null outside a git checkout, as in the test fixtures.
 */
export function gitRevision(root, file) {
  try {
    const sha = execFileSync('git', ['log', '-1', '--format=%H', '--', file], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return sha || null;
  } catch {
    return null;
  }
}

export function slugify(text) {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function countBy(items, keyFn) {
  const out = {};
  for (const item of items) {
    const key = keyFn(item);
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}
