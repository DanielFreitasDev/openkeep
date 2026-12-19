#!/usr/bin/env node
/**
 * Literal text comparison for the parity work.
 *
 * Two strings are equal only if every UTF-16 code unit is equal: nothing is
 * trimmed, normalized (no NFC/NFD), case-folded or whitespace-collapsed, so an
 * ellipsis is not three dots, a no-break space is not a space, and a curly
 * quote is not a straight one. Rendered text, accessible name and line breaks
 * are compared as three separate channels.
 *
 *   node scripts/parity/text-compare.mjs --expected keep.json --received openkeep.json [--map pairs.json] [--json]
 *   node scripts/parity/text-compare.mjs --expected-text "Criar uma nota…" --received-text "Criar uma nota..."
 *
 * A capture file is { scenario, locale, elements: [{ selector, text, accessibleName, ... }] },
 * the same shape scripts/parity/extract-texts.mjs writes.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NAMES = {
  9: 'CHARACTER TABULATION',
  10: 'LINE FEED',
  13: 'CARRIAGE RETURN',
  32: 'SPACE',
  34: 'QUOTATION MARK',
  39: 'APOSTROPHE',
  45: 'HYPHEN-MINUS',
  46: 'FULL STOP',
  160: 'NO-BREAK SPACE',
  173: 'SOFT HYPHEN',
  8201: 'THIN SPACE',
  8203: 'ZERO WIDTH SPACE',
  8208: 'HYPHEN',
  8209: 'NON-BREAKING HYPHEN',
  8211: 'EN DASH',
  8212: 'EM DASH',
  8216: 'LEFT SINGLE QUOTATION MARK',
  8217: 'RIGHT SINGLE QUOTATION MARK',
  8220: 'LEFT DOUBLE QUOTATION MARK',
  8221: 'RIGHT DOUBLE QUOTATION MARK',
  8230: 'HORIZONTAL ELLIPSIS',
  8232: 'LINE SEPARATOR',
  8233: 'PARAGRAPH SEPARATOR',
  8239: 'NARROW NO-BREAK SPACE',
  8722: 'MINUS SIGN',
  65279: 'ZERO WIDTH NO-BREAK SPACE',
};

const CONTEXT = 20;

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;

/** A code point, as the report shows it. */
function describeCodePoint(cp) {
  if (cp === null) return null;
  return { codePoint: hex(cp), char: String.fromCodePoint(cp), name: NAMES[cp] ?? null };
}

/** Escapes everything a reader could mistake for something else. */
export function escapeVisible(text) {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    out += cp >= 0x21 && cp <= 0x7e ? ch : cp === 0x20 ? ' ' : `<${hex(cp)}>`;
  }
  return out;
}

/**
 * Index of the first difference between two strings, as a UTF-16 code unit
 * index (what `String#length` and `charAt` use), as a code point index, and
 * the code point on each side (null where a string simply ends).
 */
export function firstDifference(expected, received) {
  if (expected === received) return null;
  let i = 0;
  const limit = Math.min(expected.length, received.length);
  while (i < limit && expected.charCodeAt(i) === received.charCodeAt(i)) i++;
  // Never point into the middle of a surrogate pair.
  if (i > 0 && i < Math.max(expected.length, received.length)) {
    const prev = expected.charCodeAt(i - 1);
    if (prev >= 0xd800 && prev <= 0xdbff && i < limit) i--;
  }
  const codePointIndex = [...expected.slice(0, i)].length;
  const at = (s) => (i < s.length ? s.codePointAt(i) : null);
  const slice = (s) => {
    const before = [...s.slice(0, i)].slice(-CONTEXT).join('');
    const cp = at(s);
    const head = cp === null ? '' : String.fromCodePoint(cp);
    const after = [...s.slice(i + head.length)].slice(0, CONTEXT).join('');
    return {
      before,
      at: head,
      after,
      escaped: `${escapeVisible(before)}[${escapeVisible(head)}]${escapeVisible(after)}`,
    };
  };
  return {
    utf16Index: i,
    codePointIndex,
    expected: describeCodePoint(at(expected)),
    received: describeCodePoint(at(received)),
    context: { expected: slice(expected), received: slice(received) },
  };
}

const TERMINATOR = /\r\n|[\n\r\u0085\u2028\u2029]/g;

/** The line structure of a string: terminators in order and how many words each line holds. */
export function lineStructure(text) {
  const terminators = [...text.matchAll(TERMINATOR)].map((m) => m[0]);
  const lines = text.split(TERMINATOR);
  return {
    lineCount: lines.length,
    terminators: terminators.map((t) => [...t].map((c) => hex(c.codePointAt(0))).join('+')),
    wordsPerLine: lines.map((line) => line.split(/[\s\u00a0]+/).filter(Boolean).length),
  };
}

function compareChannel(name, expected, received) {
  if (typeof expected !== 'string' || typeof received !== 'string') {
    const missing = typeof expected !== 'string' ? 'expected' : 'received';
    return { channel: name, equal: false, reason: `no ${name} in the ${missing} capture` };
  }
  const diff = firstDifference(expected, received);
  if (!diff) return { channel: name, equal: true };
  return {
    channel: name,
    equal: false,
    reason: 'text differs',
    expectedLength: { utf16: expected.length, codePoints: [...expected].length },
    receivedLength: { utf16: received.length, codePoints: [...received].length },
    ...diff,
  };
}

function compareLineBreaks(expected, received) {
  if (typeof expected !== 'string' || typeof received !== 'string') {
    return {
      channel: 'lineBreaks',
      equal: false,
      reason: 'no rendered text to take line breaks from',
    };
  }
  const a = lineStructure(expected);
  const b = lineStructure(received);
  const same = JSON.stringify(a) === JSON.stringify(b);
  if (same) return { channel: 'lineBreaks', equal: true };
  let firstLine = 0;
  while (
    firstLine < Math.min(a.lineCount, b.lineCount) &&
    a.wordsPerLine[firstLine] === b.wordsPerLine[firstLine] &&
    a.terminators[firstLine] === b.terminators[firstLine]
  ) {
    firstLine++;
  }
  return {
    channel: 'lineBreaks',
    equal: false,
    reason: 'line structure differs',
    firstDifferingLine: firstLine,
    expected: a,
    received: b,
  };
}

/**
 * Compares one element across the three channels. `scenario`, `selector` and
 * `locale` are carried into the result so a report line stands on its own.
 */
export function compareElement({
  scenario = null,
  selector = null,
  locale = null,
  expected,
  received,
}) {
  const channels = [
    compareChannel('rendered', expected?.text, received?.text),
    compareChannel('accessibleName', expected?.accessibleName, received?.accessibleName),
    compareLineBreaks(expected?.text, received?.text),
  ];
  return { scenario, selector, locale, equal: channels.every((c) => c.equal), channels };
}

/** Compares two captures element by element (matched on selector; repeats pair in order). */
export function compareCaptures(expected, received, { selectorMap = {} } = {}) {
  const scenario = expected.scenario?.name ?? received.scenario?.name ?? null;
  const locale = expected.scenario?.locale ?? received.scenario?.locale ?? null;
  const group = (capture) => {
    const map = new Map();
    for (const element of capture.elements ?? []) {
      map.set(element.selector, [...(map.get(element.selector) ?? []), element]);
    }
    return map;
  };
  // A selector map pairs an element whose accessible name differs between the
  // two apps: { "<expected selector>": "<received selector>" }.
  const a = group({
    elements: (expected.elements ?? []).map((e) => ({
      ...e,
      selector: selectorMap[e.selector] ?? e.selector,
    })),
  });
  const b = group(received);
  const results = [];
  for (const [selector, list] of a) {
    const others = b.get(selector) ?? [];
    list.forEach((element, i) => {
      if (!others[i]) {
        results.push({
          scenario,
          selector,
          locale,
          equal: false,
          missing: 'received',
          channels: [],
        });
      } else {
        results.push(
          compareElement({ scenario, selector, locale, expected: element, received: others[i] }),
        );
      }
    });
    for (const extra of others.slice(list.length)) {
      results.push({
        scenario,
        selector: extra.selector,
        locale,
        equal: false,
        missing: 'expected',
        channels: [],
      });
    }
  }
  for (const [selector, list] of b) {
    if (!a.has(selector)) {
      for (const _ of list)
        results.push({
          scenario,
          selector,
          locale,
          equal: false,
          missing: 'expected',
          channels: [],
        });
    }
  }
  return { scenario, locale, equal: results.every((r) => r.equal), results };
}

function formatCodePoint(side) {
  if (!side) return 'end of string';
  return `${side.codePoint}${side.name ? ` ${side.name}` : ''} ${JSON.stringify(side.char)}`;
}

export function formatResult(result) {
  const head = `scenario=${result.scenario ?? '-'} selector=${result.selector ?? '-'} locale=${result.locale ?? '-'}`;
  if (result.missing)
    return [`DIFF ${head}`, `  element missing in the ${result.missing} capture`].join('\n');
  if (result.equal) return `OK   ${head}`;
  const lines = [`DIFF ${head}`];
  for (const c of result.channels.filter((x) => !x.equal)) {
    if (c.channel === 'lineBreaks') {
      lines.push(
        `  lineBreaks: ${c.reason}; first differing line ${c.firstDifferingLine ?? '-'}`,
        `    expected: ${JSON.stringify(c.expected)}`,
        `    received: ${JSON.stringify(c.received)}`,
      );
    } else if (c.utf16Index === undefined) {
      lines.push(`  ${c.channel}: ${c.reason}`);
    } else {
      lines.push(
        `  ${c.channel}: first difference at UTF-16 index ${c.utf16Index}, code point index ${c.codePointIndex}`,
        `    expected ${formatCodePoint(c.expected)}   received ${formatCodePoint(c.received)}`,
        `    expected: ${c.context.expected.escaped}`,
        `    received: ${c.context.received.escaped}`,
        `    lengths: expected ${c.expectedLength.utf16} units / ${c.expectedLength.codePoints} code points, received ${c.receivedLength.utf16} / ${c.receivedLength.codePoints}`,
      );
    }
  }
  return lines.join('\n');
}

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  let report;
  const text = argValue(args, '--expected-text');
  if (text !== undefined) {
    const received = argValue(args, '--received-text') ?? '';
    report = {
      equal: false,
      results: [
        compareElement({
          scenario: argValue(args, '--scenario') ?? null,
          selector: argValue(args, '--selector') ?? null,
          locale: argValue(args, '--locale') ?? null,
          expected: { text, accessibleName: text },
          received: { text: received, accessibleName: received },
        }),
      ],
    };
    report.equal = report.results[0].equal;
  } else {
    const expectedPath = argValue(args, '--expected');
    const receivedPath = argValue(args, '--received');
    if (!expectedPath || !receivedPath) {
      console.error(
        'usage: text-compare.mjs --expected FILE --received FILE | --expected-text S --received-text S',
      );
      process.exit(2);
    }
    report = compareCaptures(
      JSON.parse(readFileSync(expectedPath, 'utf8')),
      JSON.parse(readFileSync(receivedPath, 'utf8')),
    );
  }
  if (asJson) console.info(JSON.stringify(report, null, 2));
  else {
    const differing = report.results.filter((r) => !r.equal);
    for (const r of differing) console.info(formatResult(r));
    console.info(
      `${report.results.length - differing.length} equal, ${differing.length} different`,
    );
  }
  process.exit(report.equal ? 0 : 1);
}
