// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isPhoneLayout,
  readPhoneLayerHint,
  readReflowHint,
  setPhoneLayer,
  setReflow,
} from './layout.js';

function mockWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    return { matches: min ? width >= Number(min[1]) : false } as MediaQueryList;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-mobile-layer');
  document.documentElement.removeAttribute('data-reflow');
  localStorage.clear();
});

describe('phone layer', () => {
  it('is off by default: a narrow window keeps Keep web’s layout', () => {
    mockWidth(400);
    expect(isPhoneLayout()).toBe(false);
    expect(readPhoneLayerHint()).toBe(false);
  });

  it('applies below 768px once the extra turns it on', () => {
    setPhoneLayer(true);
    mockWidth(400);
    expect(isPhoneLayout()).toBe(true);
    mockWidth(1024);
    expect(isPhoneLayout()).toBe(false);
  });

  it('is remembered for the next load, on and off', () => {
    setPhoneLayer(true);
    expect(readPhoneLayerHint()).toBe(true);
    setPhoneLayer(false);
    expect(readPhoneLayerHint()).toBe(false);
    expect(document.documentElement.hasAttribute('data-mobile-layer')).toBe(false);
  });
});

describe('reflow in narrow windows', () => {
  it('is off by default: Keep’s notes keep their least width', () => {
    expect(readReflowHint()).toBe(false);
    expect(document.documentElement.hasAttribute('data-reflow')).toBe(false);
  });

  it('sets <html data-reflow> and is remembered for the next load, on and off', () => {
    setReflow(true);
    expect(document.documentElement.hasAttribute('data-reflow')).toBe(true);
    expect(readReflowHint()).toBe(true);
    setReflow(false);
    expect(document.documentElement.hasAttribute('data-reflow')).toBe(false);
    expect(readReflowHint()).toBe(false);
  });

  it('is independent of the phone layer', () => {
    setPhoneLayer(true);
    expect(readReflowHint()).toBe(false);
    setReflow(true);
    setPhoneLayer(false);
    expect(readReflowHint()).toBe(true);
    expect(document.documentElement.hasAttribute('data-reflow')).toBe(true);
  });

  it('reads as off when storage is unavailable', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(readReflowHint()).toBe(false);
    expect(() => setReflow(true)).not.toThrow();
    expect(document.documentElement.hasAttribute('data-reflow')).toBe(true);
  });
});
