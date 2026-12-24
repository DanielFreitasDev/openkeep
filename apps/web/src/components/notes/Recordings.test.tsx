// @vitest-environment happy-dom
import type { Attachment, FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { registerLocalMedia, unregisterLocalMedia } from '../../lib/media-registry.js';
import { notesQuery } from '../../lib/notes-api.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { Recordings } from './Recordings.js';

const recording = (id: string): Attachment => ({
  id,
  kind: 'audio',
  mime: 'audio/webm',
  width: null,
  height: null,
  filename: null,
  hasThumb: false,
  text: null,
  textStatus: null,
  photoAttachmentId: null,
  createdAt: '2026-12-22T17:53:00.000Z',
  updatedAt: '2026-12-22T17:53:00.000Z',
});

const note = { id: 'note', attachments: [recording('one'), recording('two')] } as FullNote;

const i18n = createInstance();
const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
});

/** Shows the note's recordings; the first one's sound is `length` seconds long. */
function open({ editable = true, length = 60 }: { editable?: boolean; length?: number } = {}) {
  qc.setQueryData(notesQuery.queryKey, [note]);
  const recordings = (shown: FullNote) => (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={qc}>
        <Recordings note={shown} editable={editable} transcripts={null} />
      </QueryClientProvider>
    </I18nextProvider>
  );
  const { container, rerender } = render(recordings(note));
  const audio = container.querySelector('audio') as HTMLAudioElement;
  let paused = true;
  let duration = length;
  Object.defineProperties(audio, {
    duration: { get: () => duration },
    paused: { get: () => paused },
    currentTime: { value: 0, writable: true },
  });
  const set = (to: boolean) => {
    paused = to;
    fireEvent(audio, new Event(to ? 'pause' : 'play'));
  };
  audio.play = vi.fn(async () => set(false));
  audio.pause = vi.fn(() => set(true));
  fireEvent.durationChange(audio);
  return {
    audio,
    show: (shown: FullNote) => rerender(recordings(shown)),
    /** What the browser says once it has read the file to its end. */
    measured: (seconds: number) => {
      duration = seconds;
      fireEvent.durationChange(audio);
    },
  };
}

const line = () => screen.getAllByRole('slider', { name: 'Playback position' })[0]!;
const times = () => line().getAttribute('aria-valuetext');
const button = (name: string) => screen.getAllByRole('button', { name })[0]!;

describe('the recordings of an open note', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({
      lng: 'en',
      resources,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
    });
  });
  afterEach(() => {
    cleanup();
    act(() => useSnackbarStore.getState().dismiss());
  });

  it('each says when it was made and how long it is, and opens with its first play', () => {
    const { audio } = open();
    expect(screen.getAllByRole('button', { name: 'Play', description: /^Dec 22, / })).toHaveLength(
      2,
    );
    expect(times()).toBe('00:00 / 01:00');
    expect(screen.queryByText('Download Audio')).toBeNull();

    fireEvent.click(button('Play'));
    expect(audio.play).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Download Audio' }).getAttribute('download')).toBe(
      'recording.webm',
    );
    audio.currentTime = 7.4;
    fireEvent.timeUpdate(audio);
    expect(times()).toBe('00:07 / 01:00');

    fireEvent.click(button('Pause'));
    expect(audio.pause).toHaveBeenCalledOnce();
    // It stays open.
    expect(screen.getByText('Download Audio')).toBeTruthy();
  });

  it('reads a file that does not tell its length to the end, and shows nothing of it', () => {
    const { audio, measured } = open({ length: Number.POSITIVE_INFINITY });
    expect(audio.currentTime).toBeGreaterThan(1e6);
    fireEvent.timeUpdate(audio);
    expect(times()).toBe('00:00 / 00:00');
    audio.currentTime = 9.2;
    measured(9.2);
    expect(audio.currentTime).toBe(0);
    expect(times()).toBe('00:00 / 00:09');
  });

  it('goes over to the server’s copy of one just made, but not in the middle of a play', () => {
    const copy = registerLocalMedia('one', new Blob(['sound']));
    const { audio, show } = open();
    expect(audio.getAttribute('src')).toBe(copy);
    fireEvent.click(button('Play'));

    unregisterLocalMedia('one', 0);
    show({ ...note });
    expect(audio.getAttribute('src')).toBe(copy);
    expect(screen.getByRole('link', { name: 'Download Audio' }).getAttribute('href')).toBe(
      '/api/attachments/one/file',
    );
    fireEvent.click(button('Pause'));
    expect(audio.getAttribute('src')).toBe('/api/attachments/one/file');
  });

  it('a press on the line goes there at once, a drag when it is let go', () => {
    const { audio } = open();
    fireEvent.pointerDown(line());
    fireEvent.change(line(), { target: { value: '30' } });
    expect(audio.currentTime).toBe(30);
    fireEvent.change(line(), { target: { value: '45' } });
    // What plays meanwhile does not move the knob away from the pointer.
    fireEvent.timeUpdate(audio);
    expect(times()).toBe('00:45 / 01:00');
    expect(audio.currentTime).toBe(30);
    fireEvent.pointerUp(line());
    expect(audio.currentTime).toBe(45);
  });

  it('the arrows go five seconds back and forth, within the recording', () => {
    const { audio } = open({ length: 12 });
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    fireEvent.keyDown(line(), { key: 'ArrowUp' });
    expect(times()).toBe('00:10 / 00:12');
    fireEvent.keyDown(line(), { key: 'ArrowRight' });
    expect(audio.currentTime).toBe(12);
    for (const _ of [1, 2, 3]) fireEvent.keyDown(line(), { key: 'ArrowLeft' });
    expect(times()).toBe('00:00 / 00:12');
  });

  it('Remove stops it and can be undone', () => {
    const { audio } = open();
    fireEvent.click(button('Play'));
    fireEvent.click(button('Remove'));
    expect(audio.pause).toHaveBeenCalledOnce();
    const left = () => qc.getQueryData(notesQuery.queryKey)?.[0]?.attachments.map((a) => a.id);
    expect(left()).toEqual(['two']);
    const snack = useSnackbarStore.getState().current;
    expect(snack?.message).toBe('Audio deleted');
    act(() => useSnackbarStore.getState().act());
    expect(left()).toEqual(['one', 'two']);
  });

  it('offers no Remove in a note that cannot be edited', () => {
    open({ editable: false });
    fireEvent.click(button('Play'));
    expect(screen.getByText('Download Audio')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('offers the download of one this browser cannot play', () => {
    const { audio } = open();
    fireEvent.error(audio);
    expect(screen.getByText('Download Audio')).toBeTruthy();
  });
});
