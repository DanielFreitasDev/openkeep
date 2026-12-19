// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPhoneLayout, readPhoneLayerHint, setPhoneLayer } from './layout.js';

function mockWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query);
    return { matches: min ? width >= Number(min[1]) : false } as MediaQueryList;
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-mobile-layer');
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
