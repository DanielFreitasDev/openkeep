import { describe, expect, it } from 'vitest';
import { placeUnder } from './UnderButton.js';

/** Where a 34px button's popup lands in the window, given the button's corner. */
function landed(
  kind: 'menu' | 'reminder',
  [left, top]: [number, number],
  [width, height]: [number, number],
  [viewWidth, viewHeight]: [number, number],
) {
  const button = { left, top, right: left + 34, bottom: top + 34, width: 34, height: 34 };
  const { x, y } = placeUnder(
    button as DOMRect,
    { width, height },
    { width: viewWidth, height: viewHeight },
    kind,
  );
  return [left + x, top + 34 + y];
}

// Every place below was read on keep.google.com on 2026-12-23.
describe('where Keep opens what a button drops', () => {
  const box: [number, number] = [302, 255];
  const menu: [number, number] = [205.64, 240];
  const panel: [number, number] = [225, 275];

  it('opens under the button, from its left edge', () => {
    expect(landed('reminder', [770, 308], box, [1100, 900])).toEqual([770, 342]);
    expect(landed('menu', [719, 185], [196.8, 140], [1440, 900])).toEqual([719, 219]);
    expect(landed('menu', [719, 185], panel, [1440, 900])).toEqual([719, 219]);
  });

  it('lines up with the right edge of the button when the window ends too soon', () => {
    expect(landed('reminder', [1196, 463], box, [1440, 900])).toEqual([930, 497]);
    expect(landed('reminder', [442, 357], box, [700, 900])).toEqual([176, 391]);
    expect(landed('menu', [927, 308], menu, [1100, 900])[0]).toBeCloseTo(755.36);
    expect(landed('menu', [284, 160], panel, [390, 844])).toEqual([93, 194]);
  });

  it('ends with the window when neither edge fits, its border over it', () => {
    expect(landed('reminder', [164, 160], box, [390, 844])).toEqual([90, 194]);
  });

  it('has a menu go above its button as long as it stays clear of the header', () => {
    expect(landed('menu', [841, 308], menu, [1440, 500])).toEqual([841, 68]);
    expect(landed('menu', [1353, 661], panel, [1440, 700])).toEqual([1162, 386]);
    expect(landed('menu', [841, 306], menu, [1440, 360])).toEqual([841, 66]);
    expect(landed('menu', [841, 302], menu, [1440, 360])).toEqual([841, 120]);
    expect(landed('menu', [729, 200.88], panel, [1440, 420])[1]).toBeCloseTo(145);
  });

  it('never has the reminder box go above its button: it moves up over it', () => {
    expect(landed('reminder', [684, 308], box, [1440, 500])).toEqual([684, 245]);
    expect(landed('reminder', [1196, 461], box, [1440, 500])).toEqual([930, 245]);
    expect(landed('reminder', [442, 357], box, [700, 600])).toEqual([176, 345]);
    expect(landed('reminder', [684, 261], box, [1440, 300])).toEqual([684, 45]);
  });
});
