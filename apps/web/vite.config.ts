import { fileURLToPath } from 'node:url';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Dev tooling ports. The defaults are the documented ones (web 5173, API 3000,
 * preview 4173); the overrides let a second checkout — a git worktree — run its
 * own dev stack and e2e suite beside the first without fighting over a port.
 */
const apiTarget = `http://localhost:${process.env.OPENKEEP_API_PORT ?? '3000'}`;
const webPort = Number(process.env.OPENKEEP_WEB_PORT ?? 5173);
const previewPort = Number(process.env.OPENKEEP_PREVIEW_PORT ?? 4173);

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'OpenKeep',
        short_name: 'OpenKeep',
        description: 'Open-source, self-hostable Google Keep alternative',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/pwa-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/pwa-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        // Long-press the installed icon. The URLs are plain deep links the
        // shell already understands, so there is no shortcut-only code path.
        shortcuts: [
          { name: 'New note', short_name: 'Note', url: '/?compose=text' },
          { name: 'New list', short_name: 'List', url: '/?compose=list' },
          { name: 'New drawing', short_name: 'Drawing', url: '/?drawing=new' },
        ],
        // The system share sheet ("Share → OpenKeep"). POST because files can
        // only travel as multipart; the service worker intercepts it and hands
        // the payload to the /share route (see src/lib/share-target.ts).
        share_target: {
          action: '/share',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              {
                name: 'files',
                accept: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
              },
            ],
          },
        },
        screenshots: [
          {
            src: '/screenshot-wide.png',
            sizes: '1280x800',
            type: 'image/png',
            form_factor: 'wide',
            label: 'Notes board on desktop',
          },
          {
            src: '/screenshot-narrow.png',
            sizes: '390x844',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Notes board on mobile',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Install-dialog screenshots are fetched by the browser UI, never by the app.
        globIgnores: ['**/screenshot-*.png'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  resolve: {
    alias: {
      // Self-hosted Google Sans (styles/fonts.css): the package's font files, by name.
      '@google-sans': fileURLToPath(
        new URL('./node_modules/@fontsource-variable/google-sans/files', import.meta.url),
      ),
    },
  },
  server: {
    port: webPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiTarget,
        ws: true,
      },
    },
  },
  // `vite preview` serves the production build (service worker active) for
  // the PWA e2e project; same-origin /api proxying mirrors the dev server.
  preview: {
    port: previewPort,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiTarget,
        ws: true,
      },
    },
  },
  build: {
    sourcemap: true,
    // Fonts always ship as files. Vite would inline the smallest Roboto subsets as data:
    // URIs, which the production CSP (`font-src 'self'`) blocks.
    assetsInlineLimit: (filePath) => (/\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
  },
});
