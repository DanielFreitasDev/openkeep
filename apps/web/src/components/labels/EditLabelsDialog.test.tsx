// @vitest-environment happy-dom
import { type Label, LIMITS } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { ApiError } from '../../lib/api.js';
import * as labelsApi from '../../lib/labels-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUiStore } from '../../stores/ui.js';
import { EditLabelsDialog } from './EditLabelsDialog.js';

vi.mock('../../lib/labels-api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/labels-api.js')>()),
  createLabelApi: vi.fn(),
  patchLabelApi: vi.fn(),
  mergeLabelsApi: vi.fn(),
  deleteLabelApi: vi.fn(async () => undefined),
}));

const label = (name: string, parentId: string | null = null): Label => ({
  id: `id-${name}`,
  name,
  parentId,
  position: name,
  color: 'default',
  emoji: null,
  createdAt: '2026-12-22T00:00:00.000Z',
});

let qc: QueryClient;
let made: string[];

async function open(labels: Label[], { extras = false, lng = 'en' } = {}) {
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(labelsApi.labelsQuery.queryKey, labels);
  qc.setQueryData(settingsQuery.queryKey, { openkeepExtras: extras } as never);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  useUiStore.setState({ activeDialog: 'edit-labels' });
  render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <EditLabelsDialog />
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

const createField = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Create new label' });
const nameField = (name: string) => screen.getByDisplayValue<HTMLInputElement>(name);
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const press = (field: HTMLElement, key: string) => fireEvent.keyDown(field, { key });
const said = () => screen.getByTestId('dialog-announcer').textContent;
const isOpen = () => useUiStore.getState().activeDialog === 'edit-labels';
const names = () => (qc.getQueryData(labelsApi.labelsQuery.queryKey) ?? []).map((l) => l.name);

describe('EditLabelsDialog', () => {
  beforeEach(() => {
    made = [];
    vi.mocked(labelsApi.createLabelApi).mockImplementation(async (name, parentId = null) => {
      made.push(name);
      return label(name, parentId);
    });
    vi.mocked(labelsApi.patchLabelApi).mockImplementation(async (id, patch) => ({
      ...label('x'),
      id,
      ...patch,
    }));
  });
  afterEach(() => {
    cleanup();
    qc.clear();
    vi.clearAllMocks();
    useUiStore.setState({ activeDialog: null });
    useSnackbarStore.setState({ current: null });
  });

  it('makes a label and says so', async () => {
    await open([]);
    type(createField(), 'Trips');
    press(createField(), 'Enter');
    await waitFor(() => expect(said()).toBe('Label Trips created.'));
    expect(names()).toEqual(['Trips']);
    expect(createField().value).toBe('');
  });

  it('keeps the row of the new label while the focus goes on to its ✓', async () => {
    await open([label('Trips')]);
    const make = () => screen.queryByRole('button', { name: 'Create label' });
    act(() => createField().focus());
    act(() => make()!.focus());
    expect(document.activeElement).toBe(make());
    act(() => screen.getByRole('button', { name: 'Delete label' }).focus());
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    // What is left is the + that brings the row back.
    fireEvent.click(make()!);
    expect(document.activeElement).toBe(createField());
  });

  it('makes a sub-label of a name with a slash instead of failing', async () => {
    await open([label('Work')]);
    type(createField(), 'Work/Ideas');
    press(createField(), 'Enter');
    await waitFor(() => expect(names()).toEqual(['Work', 'Ideas']));
    expect(labelsApi.createLabelApi).toHaveBeenCalledWith('Ideas', 'id-Work');
  });

  it('says that a label exists already, whatever its case, and makes nothing', async () => {
    await open([label('Trips')]);
    type(createField(), 'trips');
    press(createField(), 'Enter');
    expect(said()).toBe('Label already exists');
    expect(screen.getAllByText('Label already exists')).toHaveLength(2);
    expect(createField().value).toBe('trips');
    expect(made).toEqual([]);

    // The first Escape empties the field, the next one closes the dialog.
    press(createField(), 'Escape');
    expect(createField().value).toBe('');
    expect(screen.queryAllByText('Label already exists')).toHaveLength(1);
    expect(isOpen()).toBe(true);
    press(createField(), 'Escape');
    expect(isOpen()).toBe(false);
  });

  it('in the tree, only takes a whole path for a label that exists', async () => {
    await open([label('Work'), label('Ideas', 'id-Work')], { extras: true });
    type(createField(), 'Ideas');
    press(createField(), 'Enter');
    await waitFor(() => expect(made).toEqual(['Ideas']));
    type(createField(), 'work/ideas');
    press(createField(), 'Enter');
    expect(said()).toBe('Label already exists');
  });

  it('stops at fifty characters and says why', async () => {
    await open([label('Trips')]);
    expect(createField().maxLength).toBe(50);
    expect(nameField('Trips').maxLength).toBe(50);
    type(createField(), 'x'.repeat(49));
    expect(said()).toBe('');
    type(createField(), 'x'.repeat(50));
    expect(said()).toBe('Enter a shorter label name');
  });

  it('offers no more labels at the limit', async () => {
    await open(Array.from({ length: LIMITS.labelsPerUserMax }, (_, i) => label(`l${i}`)));
    expect(
      screen.getByText('Label limit reached. Delete an existing label to add a new one.'),
    ).toBeTruthy();
    expect(createField().closest('.hidden')).not.toBeNull();
  });

  it('gives a new name when the field is left, and says so', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    fireEvent.focus(field);
    type(field, 'Travel');
    fireEvent.blur(field);
    await waitFor(() =>
      expect(labelsApi.patchLabelApi).toHaveBeenCalledWith('id-Trips', { name: 'Travel' }),
    );
    expect(said()).toBe('Label name changed to Travel.');
  });

  it('keeps the name on Escape, and goes to the pencil', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    act(() => field.focus());
    type(field, 'Travel');
    press(field, 'Escape');
    expect(field.value).toBe('Trips');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rename label' }));
    act(() => createField().focus());
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);
  });

  it('gives a name from the ✓ that Tab goes on to, and not before', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    const check = screen.getByRole('button', { name: 'Rename label' });
    act(() => field.focus());
    type(field, 'Travel');
    act(() => check.focus());
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
    fireEvent.click(check);
    await waitFor(() =>
      expect(labelsApi.patchLabelApi).toHaveBeenCalledWith('id-Trips', { name: 'Travel' }),
    );
    // Pressed again it is the pencil, which takes the whole name.
    fireEvent.click(check);
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'Travel'.length]);
  });

  it('stays in the field after Enter, and gives the next name too', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    act(() => field.focus());
    for (const name of ['Travel', 'Voyages']) {
      type(field, name);
      press(field, 'Enter');
      expect(document.activeElement).toBe(field);
      await waitFor(() =>
        expect(labelsApi.patchLabelApi).toHaveBeenLastCalledWith('id-Trips', { name }),
      );
    }
    act(() => createField().focus());
    expect(labelsApi.patchLabelApi).toHaveBeenCalledTimes(2);
  });

  it('waits with a name that is typed while it asks about deleting the label', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    act(() => field.focus());
    type(field, 'Travel');
    const bin = screen.getByRole('button', { name: 'Delete label' });
    act(() => bin.focus());
    fireEvent.click(bin);
    const question = await screen.findByRole('alertdialog');
    act(() => within(question).getByRole('button', { name: 'Cancel' }).focus());
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(names()).toEqual([]));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
  });

  it('asks before a label becomes another that has the name already', async () => {
    vi.mocked(labelsApi.mergeLabelsApi).mockResolvedValue({
      merged: [{ from: 'id-Trips', into: 'id-Travel' }],
      labels: [label('Travel')],
    });
    await open([label('Travel'), label('Trips')]);
    const field = nameField('Trips');
    const rename = () => {
      fireEvent.focus(field);
      type(field, 'travel');
      fireEvent.blur(field);
      return screen.getByRole('alertdialog');
    };

    const question = rename();
    expect(question.textContent).toContain('Merge the "Trips" label with the "Travel" label?');
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(field.value).toBe('Trips');
    expect(labelsApi.mergeLabelsApi).not.toHaveBeenCalled();
    expect(isOpen()).toBe(true);

    fireEvent.click(within(rename()).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(names()).toEqual(['Travel']));
    expect(labelsApi.mergeLabelsApi).toHaveBeenCalledWith('id-Trips', 'id-Travel');
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
    expect(said()).toBe('Label Trips merged into Travel.');
  });

  it('refuses a slash in a new name', async () => {
    await open([label('Trips')]);
    const field = nameField('Trips');
    fireEvent.focus(field);
    type(field, 'Trips/2027');
    fireEvent.blur(field);
    expect(useSnackbarStore.getState().current?.message).toBe('A label name can’t have a “/”.');
    expect(field.value).toBe('Trips');
    expect(labelsApi.patchLabelApi).not.toHaveBeenCalled();
  });

  it('with "Done", makes and renames what is still typed', async () => {
    await open([label('Trips')]);
    type(createField(), 'Books');
    const field = nameField('Trips');
    fireEvent.focus(field);
    type(field, 'Travel');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(isOpen()).toBe(false);
    await waitFor(() => expect(made).toEqual(['Books']));
    expect(labelsApi.patchLabelApi).toHaveBeenCalledWith('id-Trips', { name: 'Travel' });
  });

  it('asks before deleting, and says what is gone', async () => {
    await open([label('Trips')]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete label' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(names()).toEqual([]));
    expect(said()).toBe('Label Trips deleted.');
  });

  it('tells what the server refused in the language of the page', async () => {
    vi.mocked(labelsApi.createLabelApi).mockRejectedValue(
      new ApiError({ type: 'x', title: 'Limit', status: 409, code: 'label_limit_reached' }),
    );
    await open([], { lng: 'pt-BR' });
    const field = screen.getByRole('textbox', { name: 'Criar novo marcador' });
    type(field, 'Viagens');
    press(field, 'Enter');
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe(
        'Limite de marcadores atingido. Exclua um marcador existente para adicionar outro.',
      ),
    );
  });
});
