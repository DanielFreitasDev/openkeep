import { defineConfig, devices } from '@playwright/test';
import { GOOGLE_ENV } from './tests/google-env.js';
import { EMAIL_ENV } from './tests/inbound-email-env.js';
import {
  MEDIA_ENV,
  STUB_TRANSCRIPT,
  TRANSCRIBE_STUB_PORT,
  TRANSCRIBE_STUB_URL,
} from './tests/media-env.js';

/**
 * The stack's ports. Defaults match `pnpm dev`; OPENKEEP_API_PORT,
 * OPENKEEP_WEB_PORT and OPENKEEP_PREVIEW_PORT move a second checkout (a git
 * worktree with its own database in DATABASE_URL) out of the first one's way.
 */
const apiPort = process.env.OPENKEEP_API_PORT ?? '3000';
const webURL = `http://localhost:${process.env.OPENKEEP_WEB_PORT ?? '5173'}`;
const previewURL = `http://localhost:${process.env.OPENKEEP_PREVIEW_PORT ?? '4173'}`;

/**
 * Runs against the dev stack: Postgres (compose), API :3000, Vite :5173.
 * Locally, running servers are reused; CI boots them via the webServer
 * commands (the db must already be up + migrated — see ci.yml).
 */
export default defineConfig({
  testDir: './tests',
  // Compiles the dev server's modules once before the first test (global-setup.ts).
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 30_000,
  /**
   * Ten seconds rather than the default five, because the thing being waited on
   * is a Vite **dev** server: every test opens a fresh context, so nothing is
   * cached and a boot pulls ~270 unbundled modules. Measured on a loaded
   * machine, one batch of those took 3.5s and the first `expect` after
   * `goto('/')` lost the race — the flakiness this suite showed locally was
   * almost entirely that clock, spread across whichever specs happened to boot
   * while the box was busy. The waits themselves are still bounded, and the
   * 30s per-test timeout is unchanged, so a genuinely stuck UI still fails.
   */
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: webURL,
    trace: 'on-first-retry',
    locale: 'en-US',
    timezoneId: 'America/Fortaleza',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: /(offline-pwa|share-target|extension)\.spec\.ts/,
    },
    {
      // Production build behind `vite preview`: the service worker is active,
      // so the offline-reload flow and the share target (a POST only the
      // worker answers) can be exercised for real.
      name: 'pwa',
      use: { ...devices['Desktop Chrome'], baseURL: previewURL },
      testMatch: /(offline-pwa|share-target)\.spec\.ts/,
    },
    {
      // The browser extension (apps/extension): a persistent Chromium context
      // that loads the unpacked test build, so it gets a project of its own —
      // `--project=chromium` never starts it, and it needs only the API and
      // the dev web server, not the production preview.
      name: 'extension',
      testMatch: /extension\.spec\.ts/,
    },
  ],
  webServer: [
    {
      // The transcription engine the API is pointed at (see media-env.ts).
      command: 'node tests/transcribe-stub.ts',
      url: `${TRANSCRIBE_STUB_URL}/healthz`,
      env: {
        TRANSCRIBE_STUB_PORT: String(TRANSCRIBE_STUB_PORT),
        TRANSCRIBE_STUB_TEXT: STUB_TRANSCRIPT,
      },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: 'pnpm --filter @openkeep/server dev',
      url: `http://localhost:${apiPort}/api/healthz`,
      // The note-by-email receiver is instance configuration: its HTTP adapter
      // (no port to fight over) lets email-to-note.spec.ts deliver a message.
      // So are the media engines (Tesseract for OCR, the stub for transcripts)
      // and Google, a fake (google-env.ts) that google.spec.ts starts itself.
      env: { PORT: apiPort, ...EMAIL_ENV, ...MEDIA_ENV, ...GOOGLE_ENV },
      reuseExistingServer: !process.env.CI,
      cwd: '..',
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @openkeep/web dev',
      url: webURL,
      reuseExistingServer: !process.env.CI,
      cwd: '..',
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @openkeep/web build && pnpm --filter @openkeep/web preview',
      url: previewURL,
      reuseExistingServer: !process.env.CI,
      cwd: '..',
      timeout: 180_000,
    },
  ],
});
