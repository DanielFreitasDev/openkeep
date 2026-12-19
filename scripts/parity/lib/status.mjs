/**
 * Maps the matrix's own words onto the inventory vocabulary without losing
 * the raw text. Nothing here upgrades a status: an unknown word stays
 * `unknown` so the verifier can say so.
 */

export const RESULT_STATUSES = ['pending', 'partial', 'validated', 'divergent', 'blocked'];
export const EVIDENCE_TYPES = ['observed', 'documented', 'inferred', 'unverified'];
export const DIFFERENCE_KINDS = [
  'none',
  'measurement',
  'brand',
  'integration',
  'exclusion',
  'undeclared',
];

const EMPTY = /^[—–-]?$/;

/** "validated (brand excluded)" → { status: 'validated', qualifier: 'brand excluded', declared: 'brand' }. */
export function parseResult(raw) {
  const text = (raw ?? '').trim();
  if (EMPTY.test(text)) return { status: 'na', qualifier: null, declared: null, raw: text };
  const match = text.match(/^([A-Za-z]+)\s*(?:\((.*)\))?\s*$/);
  const word = match?.[1]?.toLowerCase() ?? '';
  const qualifier = match?.[2]?.trim() || null;
  let status;
  if (RESULT_STATUSES.includes(word)) status = word;
  else if (word === 'deviation') status = 'divergent';
  else status = 'unknown';
  return { status, qualifier, declared: declaredKind(qualifier), raw: text };
}

/** A qualifier that names a declared, inevitable difference. */
export function declaredKind(text) {
  if (!text) return null;
  if (/\bbrand\b/i.test(text)) return 'brand';
  if (/\bintegration\b/i.test(text)) return 'integration';
  if (/exclu|declared|licen[cs]e|deliberate|a11y/i.test(text)) return 'exclusion';
  return null;
}

/** First evidence word wins; the remainder of the cell is kept as a note. */
export function parseEvidence(raw) {
  const text = (raw ?? '').trim();
  if (EMPTY.test(text)) return { type: null, note: null, raw: text };
  const first = text.match(/^(observed|documented|inferred|unverified)\b/i);
  if (!first) return { type: 'unknown', note: text, raw: text };
  const rest = text.slice(first[0].length).trim();
  return { type: first[1].toLowerCase(), note: rest || null, raw: text };
}

/**
 * The Difference column. A pixel measurement or a rendering-noise remark is
 * not a behavioral difference; brand, integration and exclusion are declared
 * ones; anything else is a difference nobody has explained.
 */
export function classifyDifference(raw, resultQualifiers = []) {
  const text = (raw ?? '').trim();
  const declaredByStatus = resultQualifiers.map(declaredKind).find(Boolean) ?? null;
  if (EMPTY.test(text) || /^none\b/i.test(text)) {
    return { text, kind: 'none', declared: declaredByStatus };
  }
  if (/\bbrand\b/i.test(text)) return { text, kind: 'brand', declared: 'brand' };
  if (/\bintegration\b/i.test(text)) return { text, kind: 'integration', declared: 'integration' };
  if (/declared|deliberate|exclusion|licen[cs]e|artwork/i.test(text)) {
    return { text, kind: 'exclusion', declared: 'exclusion' };
  }
  // Measurements, rendering noise and pointers to another row are not differences.
  if (
    /%|anti-?alias|\bAA\b|sub-?pixel|half-pixel|glyph|identical|^see\b|^validated in\b/i.test(text)
  ) {
    return { text, kind: 'measurement', declared: declaredByStatus };
  }
  return { text, kind: 'undeclared', declared: declaredByStatus };
}

/**
 * Parses a Test cell into references. Backticked names with an extension are
 * files; bare backticked names are spec stems (`markdown` → markdown.spec.ts);
 * `pixel diff` and `probe` are manual proofs with no file in the repository;
 * a bare `e2e`, `integration` or `various` is a claim that names no file.
 */
export function parseTestCell(raw) {
  const text = (raw ?? '').trim();
  const refs = [];
  if (EMPTY.test(text)) return { refs, manual: [], generic: [], raw: text };
  const manual = [];
  const generic = [];
  const tokens = text.matchAll(/`([^`]+)`(?:\s*"([^"]+)")?(\s+probe)?/g);
  let rest = text;
  for (const token of tokens) {
    rest = rest.replace(token[0], ' ');
    const name = token[1];
    if (token[3]) manual.push({ kind: 'probe', label: name });
    else refs.push({ ref: name, title: token[2] ?? null });
  }
  if (/pixel\s+(diff|probe)/i.test(rest)) manual.push({ kind: 'pixel-diff', label: 'pixel diff' });
  if (/width\s*\+\s*pixel/i.test(rest) && !manual.some((m) => m.kind === 'pixel-diff')) {
    manual.push({ kind: 'pixel-diff', label: 'pixel probe' });
  }
  for (const word of ['e2e', 'integration', 'unit', 'various']) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(rest)) generic.push(word);
  }
  return { refs, manual, generic, raw: text };
}
