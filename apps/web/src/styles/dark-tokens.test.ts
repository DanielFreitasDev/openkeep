import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The dark theme's Keep-measured tokens (MATRIX DARK-01..04). The numbers in
 * the matrix come from pixel diffs against keep.google.com, which stay out of
 * the repository; this pins the values those diffs settled on, so a token
 * drifting away from Keep fails here instead of waiting for the next capture.
 */
const css = readFileSync(path.resolve(import.meta.dirname, 'app.css'), 'utf8');

function darkBlock(): string {
  const start = css.indexOf('\n.dark {');
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('\n}', start));
}

function token(block: string, name: string): string | undefined {
  return new RegExp(`\\n\\s*${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
}

describe('dark theme tokens', () => {
  const dark = darkBlock();

  it('DARK-01: board page, hairlines, card borders and menu icon', () => {
    expect(token(dark, '--surface')).toBe('#202124');
    expect(token(dark, '--k-header-line')).toBe('#5f6368');
    expect(token(dark, '--outline')).toBe('#5f6368');
    expect(token(dark, '--k-icon')).toBe('#c4c7c5');
  });

  it('DARK-02: the editor scrim is the page colour at 75%', () => {
    expect(token(dark, '--k-editor-scrim')).toBe('rgba(32, 33, 36, 0.75)');
  });

  it('DARK-03: menus, dialogs and the snackbar', () => {
    expect(token(dark, '--k-menu-bg')).toBe('#202124');
    expect(token(dark, '--k-dialog-bg')).toBe('#313235');
    expect(token(dark, '--k-snackbar-bg')).toBe('#313235');
    expect(token(dark, '--k-snackbar-action')).toBe('#8ab4f8');
  });

  it('DARK-04: the selection bar actions', () => {
    expect(token(dark, '--k-select-bar-icon')).toBe('#8ab4f8');
  });
});
