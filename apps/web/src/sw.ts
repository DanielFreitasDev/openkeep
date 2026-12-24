/// <reference lib="webworker" />
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { partOfFile } from './lib/media-parts.js';
import {
  SHARE_CACHE,
  SHARE_FILENAME_HEADER,
  SHARE_PAYLOAD_URL,
  type SharedPayload,
  shareFileUrl,
} from './lib/share-target.js';

declare let self: ServiceWorkerGlobalScope;

// App shell + assets (fonts, backgrounds) — injected at build time.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

/**
 * Some server URLs are reached by a TOP-LEVEL NAVIGATION instead of by fetch:
 * the OAuth callback the provider redirects the browser back to, an export
 * download, an attachment opened in a new tab. None of them is the app shell
 * and none of them is cacheable, so the worker must stand aside and let the
 * browser make the request itself. Answering an OAuth callback from the
 * precache hands the router a route it does not have — it renders "Not Found"
 * and social sign-in is broken for every controlled client while the server is
 * perfectly healthy.
 */
const isApiNavigation = ({ url, request }: { url: URL; request: Request }) =>
  url.pathname.startsWith('/api/') && request.mode === 'navigate';

// SPA navigations (any route, e.g. /archive) fall back to the precached shell,
// so an offline reload boots the app instead of failing the navigation.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }),
);

/**
 * Workbox caches a 200 whatever its headers say, which is wrong for exactly
 * one kind of response here: anything the server handed to a session that has
 * unlocked its protected notes. Writing those to disk would outlive the
 * fifteen-minute window the user agreed to, so returning null from
 * `cacheWillUpdate` keeps the response on screen and off the disk.
 *
 * Keyed on our own header rather than on `no-store`: Better Auth's session
 * route sets that for its own reasons, and refusing to cache the session is
 * refusing to boot offline at all.
 */
const SKIP_REVEALED = {
  cacheWillUpdate: async ({ response }: { response: Response }) =>
    response.headers.has('x-openkeep-revealed') ? null : response,
};

/**
 * Reads the app keeps in the account's own IndexedDB database (DECISIONS #63)
 * and must therefore never come from this cache: it is shared by every account
 * that signs in on this browser, and a stale copy served after a 3 s timeout
 * would paint over the newer local corpus — offline edits included — that the
 * page already shows.
 */
const LOCAL_FIRST_READS = new Set([
  '/api/notes',
  '/api/labels',
  '/api/settings',
  '/api/meta',
  '/api/auth/get-session',
]);

// Other API reads: network-first with a 3s timeout, cache fallback (offline reads).
registerRoute(
  (options) =>
    options.url.pathname.startsWith('/api/') &&
    options.request.method === 'GET' &&
    !LOCAL_FIRST_READS.has(options.url.pathname) &&
    !options.url.pathname.startsWith('/api/ws') &&
    !options.url.pathname.startsWith('/api/attachments/') &&
    !isApiNavigation(options),
  new NetworkFirst({
    cacheName: 'api-reads',
    networkTimeoutSeconds: 3,
    plugins: [
      new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 7 * 24 * 3600 }),
      SKIP_REVEALED,
    ],
  }),
);

// Attachments: immutable, cache-first for 30 days.
const ATTACHMENTS = 'attachments';
const attachments = new CacheFirst({
  cacheName: ATTACHMENTS,
  plugins: [
    new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * 24 * 3600 }),
    SKIP_REVEALED,
  ],
});
const isAttachmentRead = (options: { url: URL; request: Request }) =>
  options.url.pathname.startsWith('/api/attachments/') &&
  options.request.method === 'GET' &&
  !isApiNavigation(options);

// A player asks for a recording in parts, and this cache takes whole files only.
// Its first request brings the whole one, to play and to keep; the later ones
// are cut out of it, or by the server while it is still on its way.
registerRoute(
  (options) => isAttachmentRead(options) && options.request.headers.has('range'),
  async ({ event, request, url }) => {
    const range = request.headers.get('range') ?? '';
    const kept = await caches.match(url.href, { cacheName: ATTACHMENTS });
    if (!kept && range !== 'bytes=0-') return fetch(request);
    const whole = await attachments.handle({ event, request: new Request(url.href) });
    return partOfFile(whole, range);
  },
);
registerRoute(isAttachmentRead, attachments);

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// -------------------------------------------------------- share target

const formString = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === 'string' ? value : '';
};

/**
 * The manifest's `share_target` POSTs here. The body only exists inside this
 * request, so it is stashed in the Cache API and the browser is sent on to a
 * plain navigation the router can actually handle (see lib/share-target.ts).
 * Registered as a bare listener rather than a workbox route because workbox
 * routes are GET-only.
 */
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share') return;
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        // A share with no file still sends the part, empty.
        const files = form
          .getAll('files')
          .filter((v): v is File => v instanceof File && v.size > 0);
        const cache = await caches.open(SHARE_CACHE);
        await Promise.all(
          files.map((file, i) =>
            cache.put(
              shareFileUrl(i),
              new Response(file, {
                headers: {
                  'content-type': file.type || 'application/octet-stream',
                  [SHARE_FILENAME_HEADER]: encodeURIComponent(file.name),
                },
              }),
            ),
          ),
        );
        const payload: SharedPayload = {
          title: formString(form, 'title'),
          text: formString(form, 'text'),
          url: formString(form, 'url'),
          fileCount: files.length,
        };
        await cache.put(SHARE_PAYLOAD_URL, Response.json(payload));
      } catch {
        // Nothing stashed: /share finds no payload and just shows the board.
      }
      return Response.redirect(new URL('/share', self.location.origin).href, 303);
    })(),
  );
});

// ---------------------------------------------------------------- push

interface ReminderPush {
  type: 'reminder';
  noteId: string;
  title: string;
  remindAt: string;
}

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data: ReminderPush;
  try {
    data = event.data.json() as ReminderPush;
  } catch {
    return;
  }
  if (data.type !== 'reminder') return;
  event.waitUntil(
    self.registration.showNotification(data.title || 'Reminder', {
      body: 'OpenKeep reminder',
      icon: '/pwa-192.png',
      tag: `reminder-${data.noteId}`,
      data: { noteId: data.noteId },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const noteId = (event.notification.data as { noteId?: string } | undefined)?.noteId;
  const url = noteId ? `/?note=${noteId}` : '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          void client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
