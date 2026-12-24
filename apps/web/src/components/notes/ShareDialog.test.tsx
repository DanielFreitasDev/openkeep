// @vitest-environment happy-dom
import { type Collaborator, LIMITS } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { type ComponentProps, createRef } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import * as queries from '../../lib/queries.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { CollaboratorButton } from './CollaboratorButton.js';
import { KeepShareBox, type ShareBoxHandle } from './KeepShareBox.js';
import { ShareDialog } from './ShareDialog.js';

vi.mock('../../lib/queries.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/queries.js')>()),
  patchSettings: vi.fn(async (patch: object) => ({ sharingEnabled: true, ...patch })),
}));

const person = (name: string, role: Collaborator['role'] = 'collaborator'): Collaborator => ({
  userId: `id-${name}`,
  name,
  email: `${name.toLowerCase()}@example.com`,
  role,
});
const olga = person('Olga', 'owner');
const ana = person('Ana');
const vic = person('Vic', 'viewer');

let qc: QueryClient;

async function wrap(ui: React.ReactNode, { me = 'Olga', extras = false, sharing = true } = {}) {
  qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  qc.setQueryData(queries.sessionQuery.queryKey, { user: { id: `id-${me}` } } as never);
  qc.setQueryData(queries.settingsQuery.queryKey, {
    openkeepExtras: extras,
    sharingEnabled: sharing,
  } as never);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>,
  );
}

/** The box as its sheet holds it: the way out, and what is asked before it, are the sheet's. */
const box = createRef<ShareBoxHandle>();
const onSave = vi.fn();
const onCancel = vi.fn();
const onLeave = vi.fn();
const Box = (props: Partial<ComponentProps<typeof KeepShareBox>>) => (
  <KeepShareBox
    ref={box}
    collaborators={[olga, ana]}
    mayShare
    inDialog
    onSave={onSave}
    onCancel={onCancel}
    onLeave={onLeave}
    {...props}
  />
);

const field = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Person or email to share with' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(field(), { key });
const button = (name: string) => screen.getByRole('button', { name });
const said = () => screen.getByTestId('dialog-announcer').textContent;

describe('Collaborators', () => {
  beforeEach(() => {
    for (const heard of [onSave, onCancel, onLeave]) heard.mockReset();
    useSnackbarStore.setState({ current: null });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('lines people up with Enter, a comma and the check, and hands them over with Save', async () => {
    await wrap(<Box />);
    expect(screen.getByRole('region', { name: 'Collaborators' })).toBeTruthy();
    expect(box.current?.focusTarget()).toBe(field());
    expect(screen.queryByRole('button', { name: 'Add collaborator' })).toBeNull();
    type('Bia@Example.com');
    press('Enter');
    expect(said()).toBe('Added bia@example.com');
    expect(field().value).toBe('');
    type('caio@example.com');
    press(',');
    type('duda@example.com');
    fireEvent.click(button('Add collaborator'));
    expect(document.activeElement).toBe(field());
    fireEvent.click(button('Delete caio@example.com'));
    expect(said()).toBe('Removed caio@example.com');
    expect(onSave).not.toHaveBeenCalled();

    // What is still in the field counts too.
    type('eva@example.com');
    fireEvent.click(button('Save'));
    expect(onSave).toHaveBeenCalledExactlyOnceWith({
      added: ['bia@example.com', 'duda@example.com', 'eva@example.com'],
      removed: [],
    });
  });

  it('says for five seconds what is wrong with an address', async () => {
    await wrap(<Box />);
    vi.useFakeTimers();
    type('nobody');
    press('Enter');
    expect(screen.getByText('This email isn’t valid', { selector: 'li span' })).toBeTruthy();
    expect(said()).toBe('This email isn’t valid');
    expect(field().value).toBe('nobody');
    expect(field().getAttribute('aria-invalid')).toBe('true');
    type('ANA@example.com');
    press('Enter');
    const exists = () =>
      screen.queryByText('This email already exists', { selector: 'li span' }) !== null;
    expect(exists()).toBe(true);
    act(() => vi.advanceTimersByTime(4_900));
    expect(exists()).toBe(true);
    act(() => vi.advanceTimersByTime(200));
    expect(exists()).toBe(false);
  });

  it('shares a note among fifty people', async () => {
    const crowd = Array.from({ length: LIMITS.collaboratorsPerNoteMax - 1 }, (_, i) =>
      person(`P${i}`),
    );
    await wrap(<Box collaborators={[olga, ...crowd]} />);
    type('last@example.com');
    press('Enter');
    expect(said()).toBe('Added last@example.com');
    type('extra@example.com');
    press('Enter');
    expect(said()).toBe('This note has been shared with the maximum number of people.');
    // One who leaves makes room.
    fireEvent.click(button('Delete p0@example.com'));
    press('Enter');
    expect(said()).toBe('Added extra@example.com');
  });

  it('does not save with a wrong address in the field, and says so in a box of its own', async () => {
    await wrap(<Box />);
    type('nobody');
    fireEvent.click(button('Save'));
    const refusal = await screen.findByRole('alertdialog', { name: 'This email isn’t valid' });
    expect(within(refusal).queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(within(refusal).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(onSave).not.toHaveBeenCalled();
    expect(field().value).toBe('nobody');
  });

  it('takes a removal back when the same person is typed again', async () => {
    await wrap(<Box />);
    fireEvent.click(button('Delete ana@example.com'));
    expect(said()).toBe('Removed Ana');
    type('ana@example.com');
    press('Enter');
    expect(said()).toBe('Added Ana');
    fireEvent.click(button('Save'));
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ added: [], removed: [] });
  });

  it('asks before its sheet closes over changes, and Cancel drops them at once', async () => {
    await wrap(<Box />);
    // An address still being typed is not a change yet.
    type('bia@');
    expect(box.current?.ask()).toBe(false);
    type('bia@example.com');
    press('Enter');
    act(() => expect(box.current?.ask()).toBe(true));
    const question = await screen.findByRole('alertdialog', {
      name: 'Discard changes? Your changes won’t be saved.',
    });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(button('Delete bia@example.com')).toBeTruthy();
    expect(onLeave).not.toHaveBeenCalled();
    act(() => expect(box.current?.ask()).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onLeave).toHaveBeenCalledExactlyOnceWith();

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(button('Cancel'));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('asks before I take myself off', async () => {
    await wrap(<Box />, { me: 'Ana' });
    // Whoever edits the note may take anyone off but its owner.
    expect(screen.queryByRole('button', { name: 'Delete olga@example.com' })).toBeNull();
    fireEvent.click(button('Delete ana@example.com'));
    act(() => box.current?.save());
    const question = await screen.findByRole('alertdialog', {
      name: 'This note will no longer be shared with you.',
    });
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'OK' }));
    expect(onLeave).toHaveBeenCalledExactlyOnceWith({ added: [], removed: ['id-Ana'] });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('hands the people to whoever ends the note as well', async () => {
    await wrap(<Box />);
    type('bia@example.com');
    const end = vi.fn();
    act(() => box.current?.save(end));
    expect(end).toHaveBeenCalledExactlyOnceWith({ added: ['bia@example.com'], removed: [] });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('lets a viewer only leave', async () => {
    await wrap(<Box collaborators={[olga, ana, vic]} mayShare={false} />, { me: 'Vic' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(box.current?.focusTarget()).toBe(button('Cancel'));
    expect(screen.getAllByRole('button', { name: /^Delete/ })).toEqual([
      button('Delete vic@example.com'),
    ]);
  });

  it('leaves it to the owner to take a viewer off', async () => {
    const removable = () =>
      screen.getAllByRole('button', { name: /^Delete/ }).map((b) => b.getAttribute('aria-label'));
    await wrap(<Box collaborators={[olga, ana, vic]} />, { me: 'Ana' });
    expect(removable()).toEqual(['Delete ana@example.com']);
    cleanup();
    await wrap(<Box collaborators={[olga, ana, vic]} />);
    expect(removable()).toEqual(['Delete ana@example.com', 'Delete vic@example.com']);
  });

  it('saves nothing while sharing is turned off, and says why', async () => {
    await wrap(<Box />, { sharing: false });
    expect(screen.getByRole('status').textContent).toBe(
      "Can't share because sharing is turned off.",
    );
    type('bia@example.com');
    press('Enter');
    expect(button('Save').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button('Save'));
    expect(onSave).not.toHaveBeenCalled();
    expect(button('Delete bia@example.com')).toBeTruthy();
  });

  it('with extras, whoever edits invites and removes, and only the owner sets levels', async () => {
    const onInvite = vi.fn();
    const onRemove = vi.fn();
    await wrap(
      <ShareDialog
        open
        onOpenChange={vi.fn()}
        collaborators={[olga, ana, person('Bia'), vic]}
        isOwner={false}
        mayShare
        onInvite={onInvite}
        onRemove={onRemove}
        onRole={vi.fn()}
      />,
      { me: 'Ana', extras: true },
    );
    expect(screen.queryByRole('combobox', { name: 'Permission for Vic' })).toBeNull();
    // Bia's; a viewer is the owner's to take off.
    fireEvent.click(button('Remove'));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith('id-Bia');
    type('caio@example.com');
    fireEvent.submit(field().closest('form') as HTMLFormElement);
    expect(onInvite).toHaveBeenCalledExactlyOnceWith(['caio@example.com'], 'collaborator');
  });
});

describe('the Collaborator button', () => {
  beforeEach(() => {
    useSnackbarStore.setState({ current: null });
    vi.mocked(queries.patchSettings).mockClear();
  });
  afterEach(cleanup);

  it('opens the dialog', async () => {
    const open = vi.fn();
    await wrap(<CollaboratorButton gap="" onOpen={open} />);
    fireEvent.click(button('Collaborator'));
    expect(open).toHaveBeenCalledOnce();
    expect(useSnackbarStore.getState().current).toBeNull();
  });

  it('says that sharing is turned off, and turns it on', async () => {
    const open = vi.fn();
    await wrap(<CollaboratorButton gap="" onOpen={open} />, { sharing: false });
    expect(button('Collaborator').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button('Collaborator'));
    expect(open).not.toHaveBeenCalled();
    const notice = useSnackbarStore.getState().current;
    expect(notice?.message).toBe("Can't share because sharing is turned off.");
    expect(notice?.actionLabel).toBe('Turn on sharing');
    // Once is enough while it is up.
    fireEvent.click(button('Collaborator'));
    expect(useSnackbarStore.getState().current).toBe(notice);

    act(() => useSnackbarStore.getState().act());
    await waitFor(() => expect(button('Collaborator').getAttribute('aria-disabled')).toBeNull());
    expect(queries.patchSettings).toHaveBeenCalledExactlyOnceWith({ sharingEnabled: true });
    fireEvent.click(button('Collaborator'));
    expect(open).toHaveBeenCalledOnce();
  });
});
