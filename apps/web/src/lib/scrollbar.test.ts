import { describe, expect, it } from 'vitest';
import { scrollbarGutter } from './scrollbar.js';

describe('scrollbarGutter', () => {
  it('measures a scrollbar on <body>, where the root reports none', () => {
    expect(
      scrollbarGutter(
        { innerWidth: 1440 },
        { clientWidth: 1440 },
        { offsetWidth: 1440, clientWidth: 1428 },
      ),
    ).toBe(12);
  });

  it('measures a scrollbar on the root', () => {
    expect(
      scrollbarGutter(
        { innerWidth: 1440 },
        { clientWidth: 1425 },
        { offsetWidth: 1425, clientWidth: 1425 },
      ),
    ).toBe(15);
  });

  it('is zero without a scrollbar', () => {
    expect(
      scrollbarGutter(
        { innerWidth: 1440 },
        { clientWidth: 1440 },
        { offsetWidth: 1440, clientWidth: 1440 },
      ),
    ).toBe(0);
  });
});
