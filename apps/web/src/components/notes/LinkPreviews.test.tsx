// @vitest-environment happy-dom
import type { LinkPreview } from '@openkeep/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { useState } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { OpenLinkPreviews } from './LinkPreviews.js';

const page = (host: string, title: string | null = null): LinkPreview => ({
  url: `https://${host}/x`,
  status: 'ok',
  title,
  description: null,
  siteName: null,
  faviconUrl: null,
  imageUrl: null,
});
const announce = vi.fn();

function Note({ pages, locked }: { pages: LinkPreview[]; locked: boolean }) {
  const [previews, setPreviews] = useState(pages);
  return (
    <OpenLinkPreviews
      previews={previews}
      announce={announce}
      onRemove={
        locked ? undefined : (urls) => setPreviews(previews.filter((p) => !urls.includes(p.url)))
      }
    />
  );
}
async function open(pages: LinkPreview[], locked = false) {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ lng: 'en', resources, defaultNS: 'common' });
  render(
    <I18nextProvider i18n={i18n}>
      <Note pages={pages} locked={locked} />
    </I18nextProvider>,
  );
}
const links = () => screen.queryAllByRole('link').map((a) => a.getAttribute('href'));
const menus = () => screen.queryAllByRole('button', { name: 'Link preview options' });
const removeAt = async (i: number) => {
  fireEvent.click(menus()[i]!);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
};

afterEach(() => {
  cleanup();
  announce.mockClear();
});

describe('the link previews of an open note (CARD-17)', () => {
  it('shows three, then the rest with the focus on the first of them, and says so', async () => {
    await open(['a', 'b', 'c', 'd', 'e'].map((h) => page(`${h}.example`)));
    expect(links()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '+ 2 MORE' }));
    expect(links()).toHaveLength(5);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('href')).toBe('https://d.example/x'),
    );
    expect(announce).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'LESS' }));
    expect(links()).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Remove All' }));
    expect(links()).toEqual([]);
  });

  it('hands the focus to the next ⋮ when a preview goes, or the one before the last', async () => {
    await open([page('a.example'), page('b.example', 'B, by name'), page('c.example')]);
    await removeAt(0);
    expect(links()).toEqual(['https://b.example/x', 'https://c.example/x']);
    await waitFor(() => expect(document.activeElement).toBe(menus()[0]));
    await removeAt(1);
    expect(links()).toEqual(['https://b.example/x']);
    await waitFor(() => expect(document.activeElement).toBe(menus()[0]));
  });

  it('only opens the pages where the note takes no change', async () => {
    await open(
      ['a', 'b', 'c', 'd'].map((h) => page(`${h}.example`)),
      true,
    );
    expect(menus()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Remove All' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ 1 MORE' })).toBeTruthy();
  });
});
