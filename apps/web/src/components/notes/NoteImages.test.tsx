// @vitest-environment happy-dom
import type { Attachment, FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import * as outbox from '../../lib/media-outbox.js';
import { useUploadsStore } from '../../stores/uploads.js';
import { NoteImages } from './NoteImages.js';

const network = vi.hoisted(() => ({ online: true }));
vi.mock('../../hooks/use-online.js', () => ({ useIsOnline: () => network.online }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

const picture = (id: string) =>
  ({
    id,
    kind: 'image',
    width: 30,
    height: 20,
    updatedAt: '',
    photoAttachmentId: null,
  }) as Attachment;

async function show(lng = 'en') {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  const note = { id: 'n1', attachments: [picture('a'), picture('b')] } as FullNote;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nextProvider i18n={i18n}>
        <NoteImages note={note} />
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

const greyed = () => screen.getAllByRole('img').map((img) => img.className.includes('opacity-30'));

describe('a note’s pictures on their way to the server', () => {
  beforeEach(() => useUploadsStore.getState().reset());
  afterEach(() => {
    cleanup();
    network.online = true;
    vi.restoreAllMocks();
  });

  it('greys out the one that is uploading, under Keep’s bar', async () => {
    useUploadsStore.getState().mark('b', 'sending');
    await show();
    expect(greyed()).toEqual([false, true]);
    expect(screen.getAllByRole('status', { name: 'Uploading image' })).toHaveLength(1);
    act(() => useUploadsStore.getState().clear('b'));
    expect(greyed()).toEqual([false, false]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows it as it is while there is no connection to send it over', async () => {
    network.online = false;
    useUploadsStore.getState().mark('b', 'sending');
    await show();
    expect(greyed()).toEqual([false, false]);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says once, under them all, that some did not get through, and tries again', async () => {
    const retry = vi.spyOn(outbox, 'retryUploads').mockImplementation(() => undefined);
    useUploadsStore.getState().mark('a', 'failed');
    useUploadsStore.getState().mark('b', 'failed');
    await show('pt-BR');
    expect(greyed()).toEqual([true, true]);
    expect(screen.getAllByText('Falha no upload.')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(retry).toHaveBeenCalledExactlyOnceWith('n1');
  });
});
