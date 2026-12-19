// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { REMINDERS_VIEW_KEY, useRemindersView } from './use-reminders-view.js';

describe('useRemindersView', () => {
  beforeEach(() => localStorage.clear());

  it('starts on the list, which is Keep’s page', () => {
    const { result } = renderHook(() => useRemindersView());
    expect(result.current[0]).toBe('list');
  });

  it('remembers the calendar in this browser, and the way back', () => {
    const first = renderHook(() => useRemindersView());
    act(() => first.result.current[1]('calendar'));
    expect(first.result.current[0]).toBe('calendar');
    expect(localStorage.getItem(REMINDERS_VIEW_KEY)).toBe('calendar');

    const second = renderHook(() => useRemindersView());
    expect(second.result.current[0]).toBe('calendar');
    act(() => second.result.current[1]('list'));
    expect(renderHook(() => useRemindersView()).result.current[0]).toBe('list');
  });

  it('falls back to the list for a value it does not know', () => {
    localStorage.setItem(REMINDERS_VIEW_KEY, 'agenda');
    expect(renderHook(() => useRemindersView()).result.current[0]).toBe('list');
  });
});
