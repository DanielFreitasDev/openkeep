import { describe, expect, it } from 'vitest';

/**
 * Tailwind 4's `outline-none` sets the outline's style to none, and
 * `focus-visible:outline-2` sets only its width: together they draw no focus
 * ring at all (docs/learning/gotcha-tailwind-outline-none-hides-focus-ring.md).
 * It reads right in review, so the pair is refused here.
 */
const sources = import.meta.glob('../**/*.tsx', { query: '?raw', import: 'default', eager: true });

describe('focus ring', () => {
  it('no class list pairs outline-none with a focus-visible ring', () => {
    const offenders: string[] = [];
    for (const [file, source] of Object.entries(sources)) {
      for (const [index, line] of String(source).split('\n').entries()) {
        for (const [classes] of line.matchAll(/'[^']*'|"[^"]*"|`[^`]*/g)) {
          const tokens = classes.replace(/['"`]/g, ' ').split(/\s+/);
          if (tokens.includes('outline-none') && tokens.includes('focus-visible:outline-2')) {
            offenders.push(`${file}:${index + 1}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
