import type { FullNote } from '@openkeep/shared';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { applyNotesOverlays } from './notes-overlay.js';
import { holdRemoval, isBeingRemoved, takeHeldRemovals } from './removals.js';

const note = (id: string, ...attachments: string[]) =>
  ({ id, attachments: attachments.map((a) => ({ id: a })) }) as FullNote;
const overlaid = (list: FullNote[]) => applyNotesOverlays(list, {} as QueryClient);
const held = (list: FullNote[]) => overlaid(list).map((n) => n.attachments.map((a) => a.id));

describe('a removal that can still be undone', () => {
  afterEach(() => void takeHeldRemovals());

  it('stays off the note whatever the server sends, until it is let go', () => {
    const list = [note('n1', 'a', 'b', 'c'), note('n2', 'd')];
    const hold = holdRemoval(['a', 'c']);
    expect(held(list)).toEqual([['b'], ['d']]);
    expect(isBeingRemoved('a')).toBe(true);
    expect(isBeingRemoved('b')).toBe(false);
    hold.release();
    expect(held(list)).toEqual([['a', 'b', 'c'], ['d']]);
    expect(isBeingRemoved('a')).toBe(false);
  });

  it('leaves the notes it does not touch as they are', () => {
    const [touched, other] = [note('n1', 'a'), note('n2', 'd')];
    holdRemoval(['a']);
    const [first, second] = overlaid([touched, other]);
    expect(first).not.toBe(touched);
    expect(second).toBe(other);
  });

  it('is two when the same picture was removed twice: one Undo does not free the other', () => {
    const first = holdRemoval(['a']);
    holdRemoval(['a']);
    first.release();
    expect(isBeingRemoved('a')).toBe(true);
  });

  it('is handed over once when the page goes away, and has no say after that', () => {
    const first = holdRemoval(['a', 'b']);
    const second = holdRemoval(['c']);
    second.release();
    expect(takeHeldRemovals()).toEqual(['a', 'b']);
    expect(first.waiting()).toBe(false);
    expect(takeHeldRemovals()).toEqual([]);
  });
});
