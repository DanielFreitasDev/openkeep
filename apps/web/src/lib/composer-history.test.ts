import { describe, expect, it } from 'vitest';
import {
  type ComposerSnapshot,
  createComposerHistory,
  dropComposerFuture,
  EMPTY_COMPOSER,
  recordComposerStep,
  redoComposer,
  undoComposer,
} from './composer-history.js';

const list = (texts: string[]): ComposerSnapshot => ({
  mode: 'list',
  mixed: false,
  rows: texts.map((text, i) => ({ key: `k${i}`, text, html: '' })),
  bodyHtml: '',
});

describe('composer history (COMP-03)', () => {
  it('"New list" is a step of its own: Undo goes back to the text composer, Redo to the list', () => {
    let h = recordComposerStep(createComposerHistory(), list(['']), null, 0);
    expect(h.past).toEqual([EMPTY_COMPOSER]);
    expect(h.future).toEqual([]);

    const undone = undoComposer(h, list(['']));
    expect(undone?.present).toEqual(EMPTY_COMPOSER);
    expect(undone?.future).toEqual([list([''])]);
    h = undone ?? h;

    const redone = redoComposer(h, EMPTY_COMPOSER);
    expect(redone?.present).toEqual(list(['']));
    expect(redone?.past).toEqual([EMPTY_COMPOSER]);
  });

  it('typing in one row within the group window is one step; another row starts a new one', () => {
    let h = recordComposerStep(createComposerHistory(), list(['']), null, 0);
    h = recordComposerStep(h, list(['m']), 'row:k0', 1000);
    h = recordComposerStep(h, list(['mi']), 'row:k0', 1200);
    h = recordComposerStep(h, list(['mil']), 'row:k0', 1400);
    expect(h.past).toHaveLength(2);
    h = recordComposerStep(h, list(['mil', '']), null, 1500);
    expect(h.past).toHaveLength(3);
    expect(undoComposer(h, h.present)?.present).toEqual(list(['mil']));
  });

  it('a formatting change is a step (the html differs)', () => {
    const plain = list(['x']);
    const bold: ComposerSnapshot = {
      ...plain,
      rows: [{ key: 'k0', text: 'x', html: '<p><strong>x</strong></p>' }],
    };
    const h = recordComposerStep(createComposerHistory(plain), bold, null, 0);
    expect(h.past).toEqual([plain]);
  });

  it('nothing to undo or redo returns null, and new typing drops the redo stack', () => {
    const h = createComposerHistory();
    expect(undoComposer(h, EMPTY_COMPOSER)).toBeNull();
    expect(redoComposer(h, EMPTY_COMPOSER)).toBeNull();
    const withFuture = undoComposer(recordComposerStep(h, list(['']), null, 0), list(['']));
    expect(withFuture?.future).toHaveLength(1);
    expect(dropComposerFuture(withFuture ?? h).future).toEqual([]);
  });

  it('a body-only difference is not a step (TipTap owns the body’s typing)', () => {
    const h = recordComposerStep(
      createComposerHistory(),
      { ...EMPTY_COMPOSER, bodyHtml: '<p>typed</p>' },
      null,
      0,
    );
    expect(h.past).toEqual([]);
    expect(h.present.bodyHtml).toBe('<p>typed</p>');
  });
});
