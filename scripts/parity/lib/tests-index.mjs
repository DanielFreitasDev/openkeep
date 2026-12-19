import { basename } from 'node:path';
import { readText, walk } from './util.mjs';

/** Test files live here; everything else in the tree is application code. */
const TEST_FILE = /\.(spec|test)\.(ts|tsx|mjs|js)$/;
const TEST_ROOTS = ['e2e/tests', 'apps', 'packages', 'scripts'];

const TITLE_CALL =
  /\b(?:test|it|describe)(?:\.(?:only|skip|fixme|fail|slow|serial|parallel|concurrent))*(?:\.each\([^)]*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

export function normalizeTitle(title) {
  return title.replace(/\s+/g, ' ').trim();
}

/**
 * Every test file under the known roots with the titles of its test and
 * describe calls. A title is matched whole, or as the end of a
 * "describe > test" path.
 */
export function buildTestIndex(root) {
  const files = new Map();
  for (const top of TEST_ROOTS) {
    for (const rel of walk(`${root}/${top}`)) {
      if (!TEST_FILE.test(rel)) continue;
      const path = `${top}/${rel}`;
      const source = readText(`${root}/${path}`);
      const titles = new Set();
      for (const match of source.matchAll(TITLE_CALL)) {
        titles.add(normalizeTitle(match[2].replace(/\\(['"`\\])/g, '$1')));
      }
      files.set(path, titles);
    }
  }
  const byBasename = new Map();
  const byStem = new Map();
  for (const path of files.keys()) {
    const base = basename(path);
    byBasename.set(base, [...(byBasename.get(base) ?? []), path]);
    const stem = base.replace(/\.(spec|test)\.[a-z]+$/, '');
    byStem.set(stem, [...(byStem.get(stem) ?? []), path]);
  }
  return {
    files,
    has: (path) => files.has(path),
    hasTitle: (path, title) => files.get(path)?.has(normalizeTitle(title)) ?? false,
    resolveBasename: (name) => byBasename.get(name) ?? [],
    resolveStem: (name) => byStem.get(name) ?? [],
  };
}
