// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../../i18n/index.js';
import { useUiStore } from '../../stores/ui.js';
import { ImportExportDialog } from './ImportExportDialog.js';

async function i18nFor(lng: string) {
  const instance = createInstance();
  await instance.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** A finished import job whose summary the dialog turns into its lines. */
function stubServer(summary: Record<string, number>) {
  const job = {
    id: 'j1',
    kind: 'import',
    status: 'done',
    progress: 4,
    total: 4,
    error: null,
    summary: JSON.stringify(summary),
    downloadReady: false,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes('/api/jobs/') ? job : { jobId: 'j1' };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
}

async function importZip(lng = 'en') {
  const i18n = await i18nFor(lng);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  useUiStore.setState({ activeDialog: 'import-export' });
  const view = render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <ImportExportDialog />
      </I18nextProvider>
    </QueryClientProvider>,
  );
  const input = document.body.querySelector<HTMLInputElement>('input[type="file"][accept*="zip"]');
  expect(input).not.toBeNull();
  fireEvent.change(input as HTMLInputElement, {
    target: { files: [new File(['zip'], 'takeout.zip', { type: 'application/zip' })] },
  });
  return view;
}

beforeEach(() => {
  useUiStore.setState({ activeDialog: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useUiStore.setState({ activeDialog: null });
});

describe('ImportExportDialog › shared notes line', () => {
  it('says how many notes were shared in Keep, in the plural', async () => {
    stubServer({ imported: 4, skipped: 0, shared: 2 });
    await importZip();
    expect(await screen.findByText('Imported 4 notes (0 already existed).')).toBeTruthy();
    expect(
      screen.getByText(
        "2 notes were shared in Keep. Nobody was invited: we kept who they were shared with, and with OpenKeep extras on each note's Share dialog lets you share it again.",
      ),
    ).toBeTruthy();
  });

  it('uses the singular for exactly one', async () => {
    stubServer({ imported: 1, skipped: 0, shared: 1 });
    await importZip();
    expect(
      await screen.findByText(
        '1 note was shared in Keep. Nobody was invited: we kept who it was shared with, and with OpenKeep extras on its Share dialog lets you share it again.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/1 notes were shared/)).toBeNull();
  });

  it('shows no second line when nothing was shared', async () => {
    stubServer({ imported: 3, skipped: 1, shared: 0 });
    await importZip();
    expect(await screen.findByText('Imported 3 notes (1 already existed).')).toBeTruthy();
    expect(screen.queryByText(/shared in Keep/)).toBeNull();
  });

  it('shows no second line when the summary has no shared count at all', async () => {
    stubServer({ imported: 3, skipped: 0 });
    await importZip();
    expect(await screen.findByText('Imported 3 notes (0 already existed).')).toBeTruthy();
    expect(screen.queryByText(/shared in Keep/)).toBeNull();
  });

  it('is translated, with its own plural forms', async () => {
    stubServer({ imported: 2, skipped: 0, shared: 1 });
    const view = await importZip('pt-BR');
    await waitFor(() =>
      expect(
        screen.getByText(
          '1 nota era compartilhada no Keep. Ninguém foi convidado: guardamos com quem ela era compartilhada e, com os recursos extras do OpenKeep ativados, o diálogo Compartilhar da nota permite compartilhá-la de novo.',
        ),
      ).toBeTruthy(),
    );
    view.unmount();
    cleanup();

    stubServer({ imported: 2, skipped: 0, shared: 3 });
    await importZip('pt-BR');
    expect(
      await screen.findByText(
        '3 notas eram compartilhadas no Keep. Ninguém foi convidado: guardamos com quem elas eram compartilhadas e, com os recursos extras do OpenKeep ativados, o diálogo Compartilhar de cada nota permite compartilhá-la de novo.',
      ),
    ).toBeTruthy();
  });
});

describe('ImportExportDialog › markdown files', () => {
  async function pickMarkdown(count: number, lng = 'en', status = 200) {
    const fetchSpy = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            status === 200
              ? { imported: count, skipped: 0 }
              : { type: 'x', title: 'Payload Too Large', status, code: 'payload_too_large' },
          ),
          { status, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const i18n = await i18nFor(lng);
    useUiStore.setState({ activeDialog: 'import-export' });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nextProvider i18n={i18n}>
          <ImportExportDialog />
        </I18nextProvider>
      </QueryClientProvider>,
    );
    const input = document.body.querySelector<HTMLInputElement>(
      'input[type="file"][accept*=".md"]',
    );
    expect(input).not.toBeNull();
    const files = Array.from({ length: count }, (_, i) => new File([`# ${i}`], `n${i}.md`));
    fireEvent.change(input as HTMLInputElement, { target: { files } });
    return fetchSpy;
  }

  it('says the limit instead of uploading 101 files', async () => {
    const fetchSpy = await pickMarkdown(101);
    expect(
      await screen.findByText(
        'Import up to 100 files at a time. For more, zip them and use the field above.',
      ),
    ).toBeTruthy();
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes('/api/import/markdown'))).toBe(
      false,
    );
  });

  it('says it in the reader’s language', async () => {
    await pickMarkdown(101, 'es');
    expect(
      await screen.findByText(
        'Importa hasta 100 archivos a la vez. Para más, comprímelos en un zip y usa el campo de arriba.',
      ),
    ).toBeTruthy();
  });

  it('turns a 413 from the server into the same sentence', async () => {
    await pickMarkdown(3, 'pt-BR', 413);
    expect(
      await screen.findByText(
        'Importe até 100 arquivos por vez. Para mais, compacte-os em zip e use o campo acima.',
      ),
    ).toBeTruthy();
  });
});
