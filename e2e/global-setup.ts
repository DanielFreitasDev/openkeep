import { chromium, type FullConfig } from '@playwright/test';

/**
 * Warms the Vite dev server before the first test.
 *
 * Playwright's webServer check only proves that the server answers `/`. A dev
 * server compiles the app's few hundred modules on the first page load, and on
 * a busy machine that took longer than a test's 10s expect timeout, so the
 * first test of a run (whichever file it was in) failed waiting for the
 * composer while the next ones passed. Signing a throwaway account in and
 * loading the board here pays that compile once, under its own generous
 * deadline, so every test measures the app and not the bundler. The production
 * preview (the pwa project) is prebuilt and needs nothing.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const project = config.projects.find((p) => p.name === 'chromium');
  const baseURL = project?.use.baseURL;
  if (!baseURL) return;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL, locale: 'en-US' });
    const email = `warmup-${Date.now()}@example.test`;
    const res = await context.request.post('/api/auth/sign-up/email', {
      headers: { origin: baseURL },
      data: { name: 'Warm-up', email, password: 'warm-up-password-123' },
    });
    if (!res.ok()) throw new Error(`warm-up sign-up failed: ${res.status()}`);
    const page = await context.newPage();
    await page.goto('/', { timeout: 180_000 });
    await page.getByLabel('Take a note…').waitFor({ timeout: 180_000 });
  } finally {
    await browser.close();
  }
}
