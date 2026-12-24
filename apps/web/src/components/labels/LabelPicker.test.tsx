// @vitest-environment happy-dom
import type { Label } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n/index.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { LabelPicker } from './LabelPicker.js';

const label = (name: string): Label =>
  ({ id: `id-${name}`, name, parentId: null, position: 'a0', color: 'default' }) as Label;

/** The panel over these labels, with `on` ticked; what it asked for lands in the two mocks. */
function open(names: string[], on: string[] = []) {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  qc.setQueryData(labelsQuery.queryKey, names.map(label));
  qc.setQueryData(settingsQuery.queryKey, { openkeepExtras: false } as never);
  const onToggle = vi.fn();
  const onCreate = vi.fn((name: string) =>
    qc.setQueryData(labelsQuery.queryKey, (old) => [...(old ?? []), label(name.trim())]),
  );
  const say = vi.fn();
  render(
    <QueryClientProvider client={qc}>
      <LabelPicker
        selectedIds={on.map((n) => `id-${n}`)}
        onToggle={onToggle}
        onCreate={onCreate}
        say={say}
      />
    </QueryClientProvider>,
  );
  const field = screen.getByRole('textbox', { name: 'Enter label name' });
  return { onToggle, onCreate, say, field };
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
const names = () => screen.getAllByRole('checkbox').map((box) => box.closest('label')?.title);
/** The row Enter would act on: a label's name, or the one that makes a label. */
const spot = () => {
  const row = document.querySelector<HTMLElement>('[data-spot]');
  return row?.tagName === 'BUTTON' ? 'create' : (row?.title ?? null);
};

describe('LabelPicker (MATRIX LAB-06)', () => {
  beforeAll(() => initI18n('en'));
  afterEach(cleanup);

  it('picks out the first label that matches, and Enter puts it on', () => {
    const { field, onToggle, onCreate, say } = open(['Travel', 'Home', 'Trips']);
    expect(spot()).toBeNull();
    press('Enter');
    expect(onToggle).not.toHaveBeenCalled();
    type(field, 'tr');
    expect(names()).toEqual(['Travel', 'Trips']);
    expect(spot()).toBe('Travel');
    press('Enter');
    expect(onToggle).toHaveBeenCalledWith('id-Travel', true);
    expect(onCreate).not.toHaveBeenCalled();
    expect(say).toHaveBeenLastCalledWith('Label Travel added.');
    expect(document.activeElement).toBe(field);
  });

  it('picks out the label of that very name before the first that matches', () => {
    const { field, onToggle, say } = open(['Big trips', 'Trips'], ['Trips']);
    type(field, 'TRIPS');
    expect(spot()).toBe('Trips');
    expect(screen.queryByRole('button')).toBeNull();
    press('Enter');
    expect(onToggle).toHaveBeenCalledWith('id-Trips', false);
    expect(say).toHaveBeenLastCalledWith('Label Trips removed.');
  });

  it('makes a label with Enter only when none matches, and keeps it on top', () => {
    const { field, onCreate, say } = open(['Home', 'Work']);
    type(field, 'Zoo');
    expect(spot()).toBe('create');
    press('Enter');
    expect(onCreate).toHaveBeenCalledWith('Zoo');
    expect(say).toHaveBeenLastCalledWith('Label Zoo created and added to note.');
    expect(names()).toEqual(['Zoo', 'Home', 'Work']);
    expect((field as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(field);
  });

  it('walks the rows with the arrows, the one that makes a label last', () => {
    const { field, onToggle, onCreate } = open(['Travel', 'Trips']);
    type(field, 'tr');
    press('ArrowDown');
    expect(spot()).toBe('Trips');
    expect((document.activeElement as HTMLElement).closest('label')?.title).toBe('Trips');
    press('ArrowDown');
    expect(spot()).toBe('create');
    press('ArrowDown');
    expect(spot()).toBe('Travel');
    press('ArrowUp');
    press('ArrowUp');
    press('Enter');
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith('id-Trips', true);
    press('ArrowDown');
    press('Enter');
    expect(onCreate).toHaveBeenCalledWith('tr');
  });

  it('takes a name that differs from another by an accent for a new one', () => {
    const { field } = open(['Café']);
    type(field, 'cafe');
    expect(names()).toEqual(['Café']);
    expect(spot()).toBe('Café');
    expect(screen.getByRole('button').textContent).toContain('Create "cafe"');
  });

  it('gives the row under the pointer to Enter, and lets go of it', () => {
    open(['Home', 'Work']);
    const row = screen.getAllByRole('checkbox')[1]?.closest('label') as HTMLElement;
    fireEvent.pointerEnter(row);
    expect(spot()).toBe('Work');
    fireEvent.pointerLeave(row);
    expect(spot()).toBeNull();
  });
});
