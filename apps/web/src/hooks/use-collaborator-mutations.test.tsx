// @vitest-environment happy-dom
import type { Collaborator, FullNote } from '@openkeep/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n/index.js';
import * as apiModule from '../lib/api.js';
import { notesQuery } from '../lib/notes-api.js';
import { sessionQuery } from '../lib/queries.js';
import { useSnackbarStore } from '../stores/snackbar.js';
import { useCollaboratorMutations } from './use-collaborator-mutations.js';

vi.mock('../lib/api.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api.js')>()),
  api: vi.fn(),
}));

const refusal = (code: string, status = 422) =>
  new apiModule.ApiError({ type: 'about:blank', title: 'Text of the server', status, code });

async function setUp(lng = 'en') {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(sessionQuery.queryKey, { user: { id: 'me' } } as never);
  qc.setQueryData(notesQuery.queryKey, [
    { id: 'n1', collaborators: [{ userId: 'me', email: 'me@example.com', role: 'owner' }] },
  ] as unknown as FullNote[]);
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({
    resources,
    lng,
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  });
  const { result } = renderHook(() => useCollaboratorMutations(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
      </QueryClientProvider>
    ),
  });
  const emails = () => qc.getQueryData(notesQuery.queryKey)?.[0]?.collaborators.map((c) => c.email);
  return { m: result.current, emails };
}

const shown = () => useSnackbarStore.getState().current?.message;

describe('inviting people', () => {
  beforeEach(() => {
    useSnackbarStore.setState({ current: null });
    vi.mocked(apiModule.api).mockImplementation(async (_path, options) => {
      const invited = options?.body as Pick<Collaborator, 'email' | 'role'>;
      const { email } = invited;
      if (email.startsWith('nobody')) throw refusal('collaborator_not_registered');
      if (email.startsWith('quiet')) throw refusal('sharing_disabled_for_target');
      if (email.startsWith('lost')) throw new TypeError('Failed to fetch');
      return { userId: email, name: '', ...invited };
    });
  });

  const invite = (m: ReturnType<typeof useCollaboratorMutations>, emails: string[]) =>
    act(() => m.invite.mutateAsync({ noteId: 'n1', emails }));

  it('adds everyone and has nothing to say', async () => {
    const { m, emails } = await setUp();
    await invite(m, ['a@example.com', 'b@example.com']);
    expect(emails()).toEqual(['me@example.com', 'a@example.com', 'b@example.com']);
    expect(shown()).toBeUndefined();
  });

  it('names those it could not add, by reason, in one message', async () => {
    const { m, emails } = await setUp();
    await invite(m, [
      'nobody1@example.com',
      'a@example.com',
      'quiet@example.com',
      'nobody2@example.com',
    ]);
    expect(emails()).toEqual(['me@example.com', 'a@example.com']);
    expect(shown()).toBe(
      'No account on this instance: nobody1@example.com, nobody2@example.com; Not accepting shared notes: quiet@example.com',
    );
  });

  it('says it in the language of the page, not in the server’s English', async () => {
    const { m } = await setUp('pt-BR');
    await invite(m, ['nobody@example.com', 'lost@example.com']);
    expect(shown()).toBe(
      'Sem conta nesta instância: nobody@example.com; Não foi possível compartilhar a nota: lost@example.com',
    );
  });

  it('adds the people of a draft with the level each was given', async () => {
    const { m, emails } = await setUp();
    await act(async () => {
      m.inviteAll('n1', [
        { email: 'a@example.com', role: 'collaborator' },
        { email: 'v@example.com', role: 'viewer' },
        { email: 'b@example.com', role: 'collaborator' },
      ]);
      await vi.waitFor(() => expect(emails()).toHaveLength(4));
    });
    const sent = vi
      .mocked(apiModule.api)
      .mock.calls.slice(-3)
      .map(([, o]) => o?.body);
    expect(sent).toContainEqual({ email: 'v@example.com', role: 'viewer' });
    expect(sent).toContainEqual({ email: 'b@example.com', role: 'collaborator' });
  });
});
