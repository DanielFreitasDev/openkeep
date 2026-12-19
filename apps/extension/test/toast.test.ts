// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showToast } from '../src/lib/toast';

const toast = () => document.getElementById('openkeep-clipper-toast');
afterEach(() => {
  toast()?.remove();
  vi.useRealTimers();
});

describe('showToast', () => {
  it('shows a status with a link that opens the note safely in a new tab', () => {
    showToast({
      message: 'Saved to OpenKeep.',
      href: 'https://keep.example.com/?note=n1',
      open: true,
    });
    const root = toast()?.shadowRoot;
    expect(root?.querySelector('[role="status"]')?.textContent).toContain('Saved to OpenKeep.');
    const link = root?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://keep.example.com/?note=n1');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('announces errors as alerts', () => {
    showToast({ message: 'Nope', error: true, open: true });
    expect(toast()?.shadowRoot?.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('keeps its contents out of reach of the page unless asked', () => {
    showToast({ message: 'Private' });
    expect(toast()?.shadowRoot).toBeNull();
  });

  it('never interprets the message as HTML', () => {
    showToast({ message: '<img src=x onerror=alert(1)>', open: true });
    expect(toast()?.shadowRoot?.querySelector('img')).toBeNull();
  });

  it('replaces the previous toast, can be dismissed and disappears by itself', () => {
    vi.useFakeTimers();
    showToast({ message: 'one', open: true });
    showToast({ message: 'two', open: true });
    expect(document.querySelectorAll('#openkeep-clipper-toast')).toHaveLength(1);
    toast()?.shadowRoot?.querySelector('button')?.click();
    expect(toast()).toBeNull();

    showToast({ message: 'three', open: true });
    vi.advanceTimersByTime(8_001);
    expect(toast()).toBeNull();
  });
});
