// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFileDrop, useFileDrops } from './use-file-drop.js';

const picture = new File(['x'], 'dot.png', { type: 'image/png' });

/** A drag event as the browser makes it: `dataTransfer` carries the kinds, and the files on a drop. */
function drag(type: string, on: Element, { types = ['Files'], files = [picture] } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = { types, files, dropEffect: 'none', setData: vi.fn() };
  Object.assign(event, { dataTransfer });
  fireEvent(on, event);
  return { prevented: event.defaultPrevented, effect: dataTransfer.dropEffect, dataTransfer };
}

function Box({
  name,
  layer = 'board',
  main,
  enabled = true,
  onFiles,
}: {
  name: string;
  layer?: 'board' | 'note';
  main?: boolean;
  enabled?: boolean;
  onFiles?: (files: File[]) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const shown = useFileDrop({
    element,
    layer,
    main,
    enabled,
    onFiles: onFiles ?? (() => undefined),
  });
  return (
    <div ref={element} data-testid={name}>
      <button type="button">inside {name}</button>
      {shown && <p>cover of {name}</p>}
    </div>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  useFileDrops();
  return (
    <main>
      <aside>beside</aside>
      {children}
    </main>
  );
}

const covers = () => screen.queryAllByText(/^cover of/).map((c) => c.textContent);

describe('files dragged over the page', () => {
  afterEach(cleanup);

  it('covers the one under the pointer and gives it the files', () => {
    const onFiles = vi.fn();
    render(
      <Page>
        <Box name="composer" main />
        <Box name="card" onFiles={onFiles} />
      </Page>,
    );
    const inside = screen.getByText('inside card');
    drag('dragenter', inside);
    expect(drag('dragover', inside)).toMatchObject({ prevented: true, effect: 'copy' });
    expect(covers()).toEqual(['cover of card']);
    expect(drag('drop', inside).prevented).toBe(true);
    expect(covers()).toEqual([]);
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([picture]);
  });

  it('points at the composer over anything else, where letting go does nothing', () => {
    const onFiles = vi.fn();
    render(
      <Page>
        <Box name="composer" main onFiles={onFiles} />
        <Box name="card" onFiles={onFiles} />
        <Box name="locked" enabled={false} onFiles={onFiles} />
      </Page>,
    );
    for (const place of ['beside', 'inside locked']) {
      const element = screen.getByText(place);
      drag('dragenter', element);
      expect(drag('dragover', element)).toMatchObject({ prevented: true, effect: 'none' });
      expect(covers()).toEqual(['cover of composer']);
      // Still taken, or the browser would leave the app to show the file.
      expect(drag('drop', element).prevented).toBe(true);
    }
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('has an open note take the board’s place, even one that takes nothing', () => {
    const { rerender } = render(
      <Page>
        <Box name="composer" main />
        <Box name="card" />
        <Box name="note" layer="note" main />
      </Page>,
    );
    drag('dragover', screen.getByText('inside card'));
    expect(covers()).toEqual(['cover of note']);
    rerender(
      <Page>
        <Box name="composer" main />
        <Box name="card" />
        <Box name="note" layer="note" main enabled={false} />
      </Page>,
    );
    expect(covers()).toEqual([]);
    drag('dragover', screen.getByText('inside card'));
    expect(covers()).toEqual([]);
  });

  it('uncovers when the drag leaves the page, not when it goes from one element to the next', () => {
    render(
      <Page>
        <Box name="card" />
      </Page>,
    );
    const [box, inside] = [screen.getByTestId('card'), screen.getByText('inside card')];
    drag('dragenter', box);
    drag('dragenter', inside);
    drag('dragleave', box);
    expect(covers()).toEqual(['cover of card']);
    drag('dragleave', inside);
    expect(covers()).toEqual([]);
  });

  it('leaves alone what is not a file from outside', () => {
    render(
      <Page>
        <Box name="card" />
        <input type="file" data-testid="field" />
      </Page>,
    );
    const inside = screen.getByText('inside card');
    expect(drag('dragover', inside, { types: ['text/plain'] }).prevented).toBe(false);
    expect(drag('dragover', screen.getByTestId('field')).prevented).toBe(false);
    // A picture of the page: the browser calls it a file too.
    const { setData } = drag('dragstart', inside).dataTransfer;
    const own = setData.mock.calls[0]?.[0] as string;
    expect(drag('dragover', inside, { types: ['Files', own] }).prevented).toBe(false);
    expect(covers()).toEqual([]);
  });
});
