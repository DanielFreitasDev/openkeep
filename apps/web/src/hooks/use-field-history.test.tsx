// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { FieldSnapshot } from '../lib/field-history.js';
import { useFieldHistory } from './use-field-history.js';

const snap = (title: string): FieldSnapshot => ({ title, items: null });

function setup() {
  let live = snap('start');
  const hook = renderHook(() => useFieldHistory(() => live));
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

  it('takes a conversion made here back, to the note as it was right before', () => {
    const { hook, setLive } = setup();
    act(() => hook.result.current.record(snap('titled'), 'title'));
    // The text typed since is not a step of this history, but the state is.
    const before = { ...snap('titled'), body: { doc: 'typed' } as never };
    const list: FieldSnapshot = { title: 'titled', items: [] };
    setLive(list);
    act(() => hook.result.current.converted(before));
    expect(hook.result.current.next('undo')).toBe(before);
    act(() => {
      hook.result.current.walk('undo', list);
    });
    expect(hook.result.current.next('redo')).toBe(list);
    expect(hook.result.current.next('undo')).toEqual(snap('start'));
  });

  it('empties both stacks when somebody else converts the note', () => {
    const { hook, setLive } = setup();
    act(() => hook.result.current.record(snap('one'), null));
    act(() => hook.result.current.record(snap('two'), 'title'));
    act(() => {
      hook.result.current.walk('undo', snap('two'));
    });
    expect(hook.result.current.canUndo).toBe(true);
    expect(hook.result.current.canRedo).toBe(true);

    // The conversion rewrites the note; the new baseline is what is on screen.
    setLive(snap('converted'));
    act(() => hook.result.current.converted(null));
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
});
