// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { ColorPicker } from './ColorPicker.js';

const i18n = createInstance();
const onColor = vi.fn();
const onBackground = vi.fn();

const rows = () => screen.getAllByRole('radiogroup');
const swatch = (row: number, name: string) => within(rows()[row]!).getByRole('radio', { name });
/** What Tab stops at in each row. */
const stops = () =>
  rows().map((row) =>
    within(row)
      .getAllByRole('radio')
      .filter((s) => s.tabIndex === 0)
      .map((s) => s.getAttribute('aria-label')),
  );
const press = (key: string) => {
  fireEvent.keyDown(document.activeElement!, { key });
  return document.activeElement?.getAttribute('aria-label');
};

describe('the palette and the keyboard', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({
      lng: 'en',
      resources,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
  });
  beforeEach(() => {
    render(
      <I18nextProvider i18n={i18n}>
        <ColorPicker
          color="sand"
          background="places"
          onColor={onColor}
          onBackground={onBackground}
        />
      </I18nextProvider>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('is two Tab stops: the chosen swatch of each row', () => {
    expect(stops()).toEqual([['Sand'], ['Places']]);
  });

  it('walks a row in a ring, and chooses nothing by it', () => {
    swatch(0, 'Sand').focus();
    expect(press('ArrowRight')).toBe('Mint');
    expect(press('ArrowLeft')).toBe('Sand');
    swatch(0, 'Default').focus();
    expect(press('ArrowLeft')).toBe('Chalk');
    expect(press('ArrowRight')).toBe('Default');
    expect(press('End')).toBe('Default');
    expect(onColor).not.toHaveBeenCalled();
  });

  it('goes from one row to the other, back to where each was left', () => {
    swatch(0, 'Sand').focus();
    press('ArrowRight');
    expect(press('ArrowDown')).toBe('Places');
    press('ArrowRight');
    expect(stops()).toEqual([['Mint'], ['Travel']]);
    expect(press('ArrowDown')).toBe('Mint');
    expect(press('ArrowUp')).toBe('Travel');
    fireEvent.click(document.activeElement!);
    expect(onBackground).toHaveBeenCalledWith('travel');
  });
});
