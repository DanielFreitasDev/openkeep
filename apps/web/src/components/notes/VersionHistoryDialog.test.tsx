// @vitest-environment happy-dom
import type { FullNote, NoteVersionMeta } from '@openkeep/shared';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { settingsQuery } from '../../lib/queries.js';
import { VersionHistoryDialog } from './VersionHistoryDialog.js';

const { listVersions } = vi.hoisted(() => ({ listVersions: vi.fn() }));
vi.mock('../../lib/notes-api.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listVersions,
}));

const note = { id: 'note', title: 'Trip', collaborators: [], items: [] } as unknown as FullNote;

/** The note as it is now, then `earlier` versions, a day apart. */
const history = (earlier: number, by: string | null = 'Ana'): NoteVersionMeta[] =>
  Array.from({ length: earlier + 1 }, (_, i) => ({
    id: i === 0 ? note.id : `version-${i}`,
    createdAt: new Date(Date.UTC(2026, 11, 22 - i, 12)).toISOString(),
    createdBy: by && 'user',
    createdByName: by,
    ...(i === 0 ? { current: true as const } : {}),
  }));

const i18n = createInstance();
let qc: QueryClient;

function open({ extras = false } = {}) {
  qc.setQueryData(settingsQuery.queryKey, { openkeepExtras: extras } as never);
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={qc}>
        <VersionHistoryDialog note={note} open onOpenChange={() => {}} />
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const downloads = () => screen.queryAllByText('Download').length;
const button = (name: string) => screen.queryByRole('button', { name });

describe('version history', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({
      lng: 'en',
      resources,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
  });
  beforeEach(() => {
    listVersions.mockReset();
    qc = new QueryClient({
      defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
    });
  });
  afterEach(() => {
    cleanup();
    qc.clear();
    onlineManager.setOnline(true);
  });

  it('starts on itself, not on its first button', async () => {
    listVersions.mockResolvedValue(history(1));
    open();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
  });

  it('lists ten at a time', async () => {
    listVersions.mockResolvedValue(history(22));
    open();
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeTruthy();
    await waitFor(() => expect(downloads()).toBe(10));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getAllByText('Current Version')).toHaveLength(1);

    fireEvent.click(button('Load more')!);
    expect(downloads()).toBe(20);
    fireEvent.click(button('Load more')!);
    expect(downloads()).toBe(23);
    expect(button('Load more')).toBeNull();
  });

  it('says so when it cannot be read, and tries again when asked', async () => {
    listVersions.mockRejectedValueOnce(new Error('lost'));
    open();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('Oops! Something went wrong'),
    );
    expect(listVersions).toHaveBeenCalledOnce();
    listVersions.mockResolvedValue(history(1));
    fireEvent.click(button('Try again')!);
    await waitFor(() => expect(downloads()).toBe(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so offline as well, and reads them once the connection is back', async () => {
    onlineManager.setOnline(false);
    listVersions.mockResolvedValue(history(1));
    open({ extras: true });
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(listVersions).not.toHaveBeenCalled();
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(downloads()).toBe(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names who wrote each version, also once their account is gone', async () => {
    listVersions.mockResolvedValue([...history(0), ...history(1, null).slice(1)]);
    open();
    await waitFor(() => expect(screen.getByText('Ana')).toBeTruthy());
    expect(screen.getByText('Deleted account')).toBeTruthy();
    // Keep prints the name as the one item of a list, after a bullet.
    expect(screen.getByText('Ana').tagName).toBe('LI');
    expect(screen.getByText('Ana').parentElement?.className).toContain('list-disc');
  });

  it('restores an earlier version, never the current one, with the extras only', async () => {
    listVersions.mockResolvedValue(history(1));
    open();
    await waitFor(() => expect(downloads()).toBe(2));
    expect(button('Restore')).toBeNull();
    act(() => qc.setQueryData(settingsQuery.queryKey, { openkeepExtras: true } as never));
    expect(await screen.findAllByRole('button', { name: 'Restore' })).toHaveLength(1);
  });
});
