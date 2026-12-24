// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { resources } from '../i18n/index.js';
import { type PickedTiles, useSearchFilterName } from './use-search-filter-name.js';

const ana = { userId: 'u-ana', email: 'ana@example.com', name: 'Ana Souza', role: 'collaborator' };

async function nameOf(tiles: PickedTiles, lng = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(['notes'], [{ collaborators: [] }, { collaborators: [ana] }]);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ resources, lng, defaultNS: 'common' });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
    </QueryClientProvider>
  );
  return renderHook(() => useSearchFilterName(tiles), { wrapper }).result.current;
}

/** What the search box says it searches in (Keep: Search within "Lists"). */
describe('useSearchFilterName', () => {
  it('names each kind of tile as the tile itself', async () => {
    expect(await nameOf({})).toBeNull();
    expect(await nameOf({ type: 'list' })).toBe('Lists');
    expect(await nameOf({ type: 'list' }, 'pt-BR')).toBe('Listas');
    expect(await nameOf({ label: 'Work/Ideas' })).toBe('Work/Ideas');
    expect(await nameOf({ color: 'mint' }, 'es')).toBe('Menta');
  });

  it('calls a person by their address, and by their id once no note is shared with them', async () => {
    expect(await nameOf({ collaborator: 'u-ana' })).toBe('ana@example.com');
    expect(await nameOf({ collaborator: 'u-gone' })).toBe('u-gone');
  });

  it('puts several one after the other', async () => {
    expect(await nameOf({ type: 'url', label: 'Trips' })).toBe('URLs Trips');
  });
});
