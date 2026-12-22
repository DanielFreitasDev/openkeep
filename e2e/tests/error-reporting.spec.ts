import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { settleAnimations } from './axe.js';
import { enableExtras, signUpFreshUser } from './helpers.js';

/**
 * The browser half of optional error reporting. The API under test has no
 * endpoint configured (that half is covered by the integration suite against a
 * fake ingest), so the instance's answer is played from here: what matters is
 * what the page does with it.
 */

const META = (errorReporting: boolean) => async (route: import('@playwright/test').Route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, json: { ...(await res.json()), errorReporting } });
};

test('with no endpoint configured, an error in the page is never reported', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  const posts: string[] = [];
  await page.route('**/api/client-errors', async (route) => {
    posts.push(route.request().url());
    await route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('boom with no endpoint');
    }, 0);
  });
  await page.waitForTimeout(800);
  expect(posts).toEqual([]);
});

test('with an endpoint but OpenKeep extras off, nothing is reported', async ({ context, page }) => {
  await signUpFreshUser(context);
  await page.route('**/api/meta', META(true));
  const posts: string[] = [];
  await page.route('**/api/client-errors', async (route) => {
    posts.push(route.request().url());
    await route.fulfill({ status: 204 });
  });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('boom with extras off');
    }, 0);
  });
  await page.waitForTimeout(800);
  expect(posts).toEqual([]);
});

test('with an endpoint, an uncaught error is sent scrubbed; the opt-out stops it', async ({
  context,
  page,
}) => {
  await signUpFreshUser(context);
  await enableExtras(context);
  await page.route('**/api/meta', META(true));
  const bodies: Record<string, string>[] = [];
  await page.route('**/api/client-errors', async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await page.goto('/');
  await expect(page.getByLabel('Take a note…')).toBeVisible();

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('could not save "my private diary" for ana@example.com');
    }, 0);
  });
  await expect.poll(() => bodies.length, { timeout: 8000 }).toBe(1);
  const sent = JSON.stringify(bodies[0]);
  expect(sent).toContain('could not save');
  expect(sent).not.toContain('ana@example.com');
  expect(sent).not.toContain('my private diary');
  expect(bodies[0]?.route).toBe('/');

  // An unhandled promise rejection counts too.
  await page.evaluate(() => {
    void Promise.reject(new Error('a rejected promise'));
  });
  await expect.poll(() => bodies.length, { timeout: 8000 }).toBe(2);

  // Settings → the account can opt out, and then nothing more is sent.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByRole('heading', { name: 'Error reports' })).toBeVisible();
  await settleAnimations(page);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .include('[role="dialog"]')
    .analyze();
  expect(
    axe.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id),
  ).toEqual([]);
  const toggle = settings.getByRole('checkbox', { name: 'Send error reports from this browser' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect
    .poll(async () =>
      (await context.request.get('/api/settings')).json().then((s) => s.errorReports),
    )
    .toBe(false);
  await page.keyboard.press('Escape');

  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('after opting out');
    }, 0);
  });
  await page.waitForTimeout(1000);
  expect(bodies).toHaveLength(2);
});
