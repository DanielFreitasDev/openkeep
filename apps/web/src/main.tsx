// Must run before anything parses with zod (see the module).
import './lib/zod-csp.js';
import '@fontsource/roboto/400.css';
// Keep's italic lines (the Trash banner, the collaborator's "(Owner)") use
// Roboto's real italic face; without it Chrome slants the upright one.
import '@fontsource/roboto/400-italic.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import './styles/app.css';
import { registerSW } from 'virtual:pwa-register';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import i18n, { initI18n } from './i18n/index.js';
import { ApiError } from './lib/api.js';
import { watchConnection } from './lib/connection.js';
import { installErrorReporting } from './lib/error-reporting.js';
import { createKeepHistory } from './lib/keep-history.js';
import { readPhoneLayerHint, readReflowHint } from './lib/layout.js';
import { bootLocalAccount } from './lib/local-account.js';
import { registerNoteMutationDefaults } from './lib/note-mutation-defaults.js';
import { notesQuery } from './lib/notes-api.js';
import { routeTree } from './routeTree.gen.js';
import { useSnackbarStore } from './stores/snackbar.js';

void initI18n();

// PWA: prompt-style updates via the snackbar.
const updateSW = registerSW({
  onNeedRefresh() {
    useSnackbarStore.getState().stand('update', {
      message: i18n.t('common:updateAvailable'),
      actionLabel: i18n.t('common:reload'),
      onAction: () => void updateSW(true),
      closable: true,
    });
  },
});

// React Query assumes "online" until the browser fires an event. A page that
// boots offline (a reload, a fresh tab) must start paused, or it resumes the
// restored outbox straight into failed requests and drops it (DECISIONS #63).
onlineManager.setOnline(navigator.onLine);
watchConnection();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: {
      // Server replies (ApiError) fail fast; transport failures while the
      // browser claims to be online retry with backoff before erroring.
      // Fully offline mutations pause instead (networkMode 'online').
      retry: (failureCount, error) => !(error instanceof ApiError) && failureCount < 3,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
    },
  },
});

registerNoteMutationDefaults(queryClient);
const reportError = installErrorReporting(queryClient);

// The address bar follows Keep (`/#archive`, `/#NOTE/<id>`); the router keeps
// its path routes. A list note's address says LIST, which only the cached notes
// can tell, so the bar is rewritten whenever they change.
const history = createKeepHistory({
  noteKind: (id) => {
    const note = queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === id);
    return note ? (note.type === 'list' ? 'LIST' : 'NOTE') : undefined;
  },
});
queryClient.getQueryCache().subscribe(() => history.syncNoteKind());

const router = createRouter({
  routeTree,
  history,
  context: { queryClient },
  defaultPreload: 'intent',
  scrollRestoration: true,
  // A render error caught by the router's boundary never reaches window.onerror.
  defaultOnCatch: (error) => void reportError(error, 'react'),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

// Lay the page out as the last session did (the phone layer is an extra)
// before settings arrive, so a reload does not flash the other layout.
if (readPhoneLayerHint()) document.documentElement.setAttribute('data-mobile-layer', '');
if (readReflowHint()) document.documentElement.setAttribute('data-reflow', '');

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('missing #root element');

// Paint the last signed-in account's local copy before the first render, so
// an offline cold start (or a fresh tab) opens on the board rather than a
// blank page; the shell's guard decides whether it may also replay writes.
void bootLocalAccount(queryClient).finally(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
});
