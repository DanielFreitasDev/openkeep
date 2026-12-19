// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { FieldSnapshot } from '../lib/field-history.js';
import { useFieldHistory } from './use-field-history.js';

const snap = (title: string): FieldSnapshot => ({ title, items: null });

function setup(initialKey = 'n1:text') {
  let live = snap('start');
  const hook = renderHook(({ resetKey }) => useFieldHistory(() => live, resetKey), {
    initialProps: { resetKey: initialKey },
  });
  return {
    hook,
    setLive: (next: FieldSnapshot) => {
      live = next;
    },
  };
}

describe('useFieldHistory', () => {
  it('starts with nothing to undo or redo', () => {
    const { hook } = setup();
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.canRedo).toBe(false);
  });

  it('records a step, walks back, and walks forward again', () => {
    const { hook, setLive } = setup();
    act(() => hook.result.current.record(snap('edited'), null));
    setLive(snap('edited'));
    expect(hook.result.current.canUndo).toBe(true);

    let back: FieldSnapshot | null = null;
    act(() => {
      back = hook.result.current.walk('undo', snap('edited'));
    });
    expect(back).toEqual(snap('start'));
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.canRedo).toBe(true);

    let forward: FieldSnapshot | null = null;
    act(() => {
      forward = hook.result.current.walk('redo', snap('start'));
    });
    expect(forward).toEqual(snap('edited'));
    expect(hook.result.current.canRedo).toBe(false);
  });

  it('walk returns null when there is nothing to walk to', () => {
    const { hook } = setup();
    let result: FieldSnapshot | null = snap('sentinel');
    act(() => {
      result = hook.result.current.walk('undo', snap('start'));
    });
    expect(result).toBeNull();
  });

  it('empties both stacks when the note is converted (the reset key changes)', () => {
    const { hook, setLive } = setup('n1:text');
    act(() => hook.result.current.record(snap('one'), null));
    act(() => hook.result.current.record(snap('two'), 'title'));
    act(() => {
      hook.result.current.walk('undo', snap('two'));
    });
    expect(hook.result.current.canUndo).toBe(true);
    expect(hook.result.current.canRedo).toBe(true);

    // The conversion rewrites the note; the new baseline is what is on screen.
    setLive(snap('converted'));
    hook.rerender({ resetKey: 'n1:list' });
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.canRedo).toBe(false);

    // And the fresh ring starts from the converted baseline.
    act(() => hook.result.current.record(snap('after'), null));
    let back: FieldSnapshot | null = null;
    act(() => {
      back = hook.result.current.walk('undo', snap('after'));
    });
    expect(back).toEqual(snap('converted'));
  });

  it('keeps the ring when the reset key stays the same across renders', () => {
    const { hook } = setup('n1:text');
    act(() => hook.result.current.record(snap('one'), null));
    hook.rerender({ resetKey: 'n1:text' });
    expect(hook.result.current.canUndo).toBe(true);
  });
});
