// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import { EmptyView } from './EmptyView.js';

describe('EmptyView', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('says that the notes are loading once that takes a moment, then what the view lacks', async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ resources, lng: 'en', defaultNS: 'common' });
    const view = (loading: boolean) => (
      <I18nextProvider i18n={i18n}>
        <EmptyView svg="<svg/>" text="No notes in Trash" loading={loading} />
      </I18nextProvider>
    );
    const { container, rerender } = render(view(true));
    const said = () => container.textContent?.trim();
    act(() => vi.advanceTimersByTime(217));
    expect(said()).toBe('');
    act(() => vi.advanceTimersByTime(1));
    expect(said()).toBe('Loading notes...');
    rerender(view(false));
    expect(said()).toBe('No notes in Trash');
  });
});
