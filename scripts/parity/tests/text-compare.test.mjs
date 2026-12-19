import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  compareCaptures,
  compareElement,
  escapeVisible,
  firstDifference,
  formatResult,
} from '../text-compare.mjs';

const compare = (expected, received) =>
  compareElement({
    scenario: 'unit',
    selector: 'role=button[name="x"]',
    locale: 'pt-BR',
    expected: { text: expected, accessibleName: expected },
    received: { text: received, accessibleName: received },
  });

const rendered = (result) => result.channels.find((c) => c.channel === 'rendered');

test('identical strings pass on every channel', () => {
  const result = compare('Criar uma nota…', 'Criar uma nota…');
  assert.equal(result.equal, true);
  assert.ok(result.channels.every((c) => c.equal));
});

test('identical multi-line strings pass, including their line breaks', () => {
  assert.equal(compare('a b\nc', 'a b\nc').equal, true);
});

test('"Criar uma nota…" is not "Criar uma nota..."', () => {
  const result = compare('Criar uma nota…', 'Criar uma nota...');
  assert.equal(result.equal, false);
  const diff = rendered(result);
  assert.equal(diff.utf16Index, 14);
  assert.equal(diff.codePointIndex, 14);
  assert.equal(diff.expected.codePoint, 'U+2026');
  assert.equal(diff.received.codePoint, 'U+002E');
  assert.equal(diff.expectedLength.utf16, 15);
  assert.equal(diff.receivedLength.utf16, 17);
  assert.equal(diff.context.expected.escaped, 'Criar uma nota[<U+2026>]');
  assert.equal(diff.context.received.escaped, 'Criar uma nota[.]..');
});

test('a no-break space is not a space', () => {
  const diff = rendered(compare('1 item', '1\u00a0item'));
  assert.equal(diff.utf16Index, 1);
  assert.equal(diff.expected.codePoint, 'U+0020');
  assert.equal(diff.received.codePoint, 'U+00A0');
  assert.equal(diff.received.name, 'NO-BREAK SPACE');
});

test('curly quotes are not straight quotes', () => {
  const result = compare('Don\u2019t', "Don't");
  const diff = rendered(result);
  assert.equal(diff.utf16Index, 3);
  assert.equal(diff.expected.codePoint, 'U+2019');
  assert.equal(diff.received.codePoint, 'U+0027');
  const double = rendered(compare('\u201cOlá\u201d', '"Olá"'));
  assert.equal(double.utf16Index, 0);
  assert.equal(double.expected.codePoint, 'U+201C');
  assert.equal(double.received.codePoint, 'U+0022');
});

test('an en dash is not a hyphen', () => {
  const diff = rendered(compare('9–5', '9-5'));
  assert.equal(diff.utf16Index, 1);
  assert.equal(diff.expected.codePoint, 'U+2013');
  assert.equal(diff.received.codePoint, 'U+002D');
});

test('case differences are differences', () => {
  const diff = rendered(compare('Arquivar', 'arquivar'));
  assert.equal(diff.utf16Index, 0);
  assert.equal(diff.expected.codePoint, 'U+0041');
  assert.equal(diff.received.codePoint, 'U+0061');
});

test('a trailing space is a difference, reported at the end of the shorter string', () => {
  const result = compare('Fechar', 'Fechar ');
  assert.equal(result.equal, false);
  const diff = rendered(result);
  assert.equal(diff.utf16Index, 6);
  assert.equal(diff.expected, null);
  assert.equal(diff.received.codePoint, 'U+0020');
  // Both channels that carry text catch it; the line structure is the same.
  assert.equal(result.channels.find((c) => c.channel === 'accessibleName').equal, false);
  assert.equal(result.channels.find((c) => c.channel === 'lineBreaks').equal, true);
});

test('no normalization: a precomposed letter is not a letter plus a combining mark', () => {
  const diff = rendered(compare('é', 'e\u0301'));
  assert.equal(diff.utf16Index, 0);
  assert.equal(diff.expected.codePoint, 'U+00E9');
  assert.equal(diff.received.codePoint, 'U+0065');
});

test('the code point index differs from the UTF-16 index after an astral character', () => {
  const diff = firstDifference('😀a', '😀b');
  assert.equal(diff.utf16Index, 2);
  assert.equal(diff.codePointIndex, 1);
  const inside = firstDifference('😀', '😁');
  assert.equal(inside.utf16Index, 0);
  assert.equal(inside.expected.codePoint, 'U+1F600');
  assert.equal(inside.received.codePoint, 'U+1F601');
});

test('rendered text, accessible name and line breaks are separate channels', () => {
  const onlyName = compareElement({
    expected: { text: 'Fechar', accessibleName: 'Fechar' },
    received: { text: 'Fechar', accessibleName: 'Close' },
  });
  assert.deepEqual(
    onlyName.channels.map((c) => [c.channel, c.equal]),
    [
      ['rendered', true],
      ['accessibleName', false],
      ['lineBreaks', true],
    ],
  );
  const onlyBreak = compareElement({
    expected: { text: 'Nova\nlista', accessibleName: 'Nova lista' },
    received: { text: 'Nova lista', accessibleName: 'Nova lista' },
  });
  assert.deepEqual(
    onlyBreak.channels.map((c) => [c.channel, c.equal]),
    [
      ['rendered', false],
      ['accessibleName', true],
      ['lineBreaks', false],
    ],
  );
  // The same words wrapped elsewhere keep the line count and differ in shape.
  const wrapped = compareElement({
    expected: { text: 'a b\nc', accessibleName: '' },
    received: { text: 'a\nb c', accessibleName: '' },
  });
  assert.equal(wrapped.channels.find((c) => c.channel === 'lineBreaks').equal, false);
  // CRLF is not LF.
  assert.equal(
    compareElement({ expected: { text: 'a\r\nb' }, received: { text: 'a\nb' } }).channels[2].equal,
    false,
  );
});

test('captures match on selector; a missing element is a difference', () => {
  const capture = (elements) => ({ scenario: { name: 's', locale: 'pt-BR' }, elements });
  const same = compareCaptures(
    capture([{ selector: 'a', text: 'x', accessibleName: 'x' }]),
    capture([{ selector: 'a', text: 'x', accessibleName: 'x' }]),
  );
  assert.equal(same.equal, true);
  const different = compareCaptures(
    capture([
      { selector: 'a', text: 'x', accessibleName: 'x' },
      { selector: 'b', text: 'y', accessibleName: 'y' },
    ]),
    capture([
      { selector: 'a', text: 'x', accessibleName: 'x' },
      { selector: 'c', text: 'y', accessibleName: 'y' },
    ]),
  );
  assert.equal(different.equal, false);
  assert.deepEqual(
    different.results.filter((r) => !r.equal).map((r) => [r.selector, r.missing]),
    [
      ['b', 'received'],
      ['c', 'expected'],
    ],
  );
});

test('a selector map pairs elements whose names differ', () => {
  const capture = (selector, text) => ({
    scenario: { name: 's', locale: 'pt-BR' },
    elements: [{ selector, text, accessibleName: text }],
  });
  const keep = capture('role=button[name="Arquivo"s]', 'Arquivo');
  const ours = capture('role=button[name="Arquivadas"s]', 'Arquivadas');
  assert.equal(compareCaptures(keep, ours).results.length, 2);
  const mapped = compareCaptures(keep, ours, {
    selectorMap: { 'role=button[name="Arquivo"s]': 'role=button[name="Arquivadas"s]' },
  });
  assert.equal(mapped.results.length, 1);
  assert.equal(rendered(mapped.results[0]).utf16Index, 6);
});

test('the report names scenario, selector, locale, indexes and code points', () => {
  const text = formatResult(compare('Criar uma nota…', 'Criar uma nota...'));
  for (const piece of [
    'scenario=unit',
    'selector=role=button[name="x"]',
    'locale=pt-BR',
    'UTF-16 index 14',
    'code point index 14',
    'U+2026',
    'U+002E',
  ]) {
    assert.ok(text.includes(piece), `missing ${piece} in:\n${text}`);
  }
});

test('escapeVisible makes look-alikes visible', () => {
  assert.equal(escapeVisible('a\u00a0b'), 'a<U+00A0>b');
});

test('the CLI exits 1 on a difference and 0 on equal strings', () => {
  const script = fileURLToPath(new URL('../text-compare.mjs', import.meta.url));
  const run = (a, b) =>
    spawnSync(
      process.execPath,
      [script, '--expected-text', a, '--received-text', b, '--locale', 'pt-BR'],
      { encoding: 'utf8' },
    );
  const bad = run('Criar uma nota…', 'Criar uma nota...');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /UTF-16 index 14/);
  assert.equal(run('Criar uma nota…', 'Criar uma nota…').status, 0);

  const dir = mkdtempSync(join(tmpdir(), 'parity-compare-'));
  try {
    const file = (name, text) => {
      const path = join(dir, name);
      writeFileSync(
        path,
        JSON.stringify({
          scenario: { name: 's', locale: 'pt-BR' },
          elements: [{ selector: 'a', text, accessibleName: text }],
        }),
      );
      return path;
    };
    const out = execFileSync(
      process.execPath,
      [script, '--expected', file('a.json', 'ok'), '--received', file('b.json', 'ok')],
      { encoding: 'utf8' },
    );
    assert.match(out, /1 equal, 0 different/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
