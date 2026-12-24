// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ComponentProps } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { ConfirmDialog } from './ConfirmDialog.js';

const i18n = createInstance();
beforeAll(() =>
  i18n.use(initReactI18next).init({
    lng: 'en',
    resources,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  }),
);
afterEach(cleanup);

const ask = (props: Partial<ComponentProps<typeof ConfirmDialog>> = {}) => {
  const heard = { onOpenChange: vi.fn(), onConfirm: vi.fn(), onCancel: vi.fn() };
  render(
    <I18nextProvider i18n={i18n}>
      <ConfirmDialog open title="Sure?" text="It goes." confirmLabel="Go" {...heard} {...props} />
    </I18nextProvider>,
  );
  return heard;
};
const veil = () => document.querySelector('[role=presentation][data-composer-popover]')!;

it('is called off by a click beside it, by Escape and by its ×, which answers nothing', async () => {
  const heard = ask({ closable: true });
  fireEvent.click(veil());
  expect(heard.onOpenChange).toHaveBeenLastCalledWith(false);
  await act(async () => fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' }));
  expect(heard.onOpenChange).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' }).at(-1)!);
  expect(heard.onOpenChange).toHaveBeenCalledTimes(3);
  expect(heard.onConfirm).not.toHaveBeenCalled();
  expect(heard.onCancel).not.toHaveBeenCalled();
});

it('answers once, and closes', () => {
  const heard = ask();
  // No × unless both answers do something.
  expect(screen.getAllByRole('button')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Go' }));
  expect(heard.onConfirm).toHaveBeenCalledOnce();
  expect(heard.onOpenChange).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(heard.onCancel).toHaveBeenCalledOnce();
});

it('starts with the focus on the question, or on its blue answer when asked to', async () => {
  ask();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alertdialog')));
  cleanup();
  ask({ focusAnswer: true });
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Go' })),
  );
});
