import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { settleAnimations } from './axe.js';
import { cardByTitle, cardRootByTitle, enableExtras, signUpFreshUser } from './helpers.js';
import { storedZip } from './zip.js';

/**
 * A Takeout archive whose notes were shared in Keep: the import records who with
 * (and the page titles Keep fetched for links), invites nobody, and the owner
 * decides, in the note's Share dialog, whom to share it with again.
 */
test('imported sharees are shown, never invited, and shared again on request', async ({
  browser,
}) => {
  const ownerCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const friendCtx: BrowserContext = await browser.newContext({ locale: 'en-US' });
  const owner: Page = await ownerCtx.newPage();
  const friend: Page = await friendCtx.newPage();

  await signUpFreshUser(ownerCtx, 'Owner');
  await enableExtras(ownerCtx);
  const friendEmail = `e2e-friend-${randomUUID().slice(0, 10)}@example.com`;
  const signup = await friendCtx.request.post('/api/auth/sign-up/email', {
    data: { email: friendEmail, password: 'password-123', name: 'Friend' },
    headers: {
      'x-forwarded-for': `10.9.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });
  expect(signup.ok()).toBeTruthy();
  const ghostEmail = `e2e-ghost-${randomUUID().slice(0, 10)}@example.com`;

  const unique = randomUUID().slice(0, 8);
  const title = `Trip plan ${unique}`;
  const link = `https://takeout-${unique}.example.com/post`;
  const zip = storedZip([
    {
      name: 'Takeout/Keep/trip.json',
      data: JSON.stringify({
        title,
        textContent: `Booking notes ${link}`,
        createdTimestampUsec: Date.now() * 1000,
        sharees: [
          { email: 'someone@example.com', isOwner: true, type: 'USER' },
          { email: friendEmail, type: 'USER' },
          { email: ghostEmail, type: 'USER' },
        ],
        annotations: [
          {
            source: 'WEBLINK',
            url: link,
            title: `Annotated ${unique}`,
            description: 'What Keep recorded',
            imageUrl: 'https://cdn.example.com/cover.png',
          },
        ],
      }),
    },
  ]);

  await friend.goto('/');
  await expect(friend.getByLabel('Take a note…')).toBeVisible();
  await owner.goto('/');

  // Import through the dialog.
  await owner.getByRole('button', { name: 'OpenKeep account' }).click();
  await owner.getByRole('menuitem', { name: 'Import / Export' }).click();
  const dialog = owner.getByRole('dialog', { name: 'Import / Export' });
  await dialog.locator('input[type="file"][accept*="zip"]').setInputFiles({
    name: 'takeout.zip',
    mimeType: 'application/zip',
    buffer: zip,
  });
  await expect(dialog.getByText('Imported 1 notes')).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(/Nobody was invited/)).toBeVisible();
  await owner.keyboard.press('Escape');

  // The note is there, and the link chip drew from what Keep recorded.
  await expect(cardByTitle(owner, title)).toBeVisible();
  await expect(cardRootByTitle(owner, title).getByText(`Annotated ${unique}`)).toBeVisible();

  // Nothing reached the friend.
  await friend.reload();
  await expect(friend.getByLabel('Take a note…')).toBeVisible();
  await expect(cardByTitle(friend, title)).toHaveCount(0);

  // The owner sees who Keep had it shared with.
  await cardRootByTitle(owner, title).hover();
  await cardRootByTitle(owner, title).getByRole('button', { name: 'Collaborator' }).click();
  const share = owner.getByRole('dialog', { name: 'Collaborators' });
  await expect(share.getByRole('heading', { name: 'Shared in Keep with' })).toBeVisible();
  await expect(share.getByText(friendEmail)).toBeVisible();
  await expect(share.getByText(ghostEmail)).toBeVisible();
  await expect(share.getByText('someone@example.com')).toHaveCount(0);

  // Accessible and in bounds in both themes and at phone width.
  for (const colorScheme of ['light', 'dark'] as const) {
    await owner.emulateMedia({ colorScheme });
    await owner.setViewportSize({ width: 360, height: 740 });
    const box = await share.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 360).toBe(true);
    await settleAnimations(owner);
    const results = await new AxeBuilder({ page: owner })
      .withTags(['wcag2a', 'wcag2aa'])
      .include('[role="dialog"]')
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(
      serious.map((v) => v.id),
      `axe (${colorScheme})`,
    ).toEqual([]);
    await owner.setViewportSize({ width: 1280, height: 720 });
  }

  // Sharing one person is an explicit act — here with the keyboard alone.
  const shareFriend = share.getByRole('button', { name: `Share with ${friendEmail}` });
  await shareFriend.focus();
  await owner.keyboard.press('Enter');
  await expect(cardByTitle(friend, title)).toBeVisible({ timeout: 8000 });
  await expect(share.getByRole('button', { name: `Share with ${friendEmail}` })).toHaveCount(0);

  // Everyone else: the person with no account says why instead of failing silently.
  await share.getByRole('button', { name: 'Share with everyone' }).click();
  await expect(share.getByText('No account on this instance')).toBeVisible();

  // Forgetting drops the information.
  await share.getByRole('button', { name: `Forget ${ghostEmail}` }).click();
  await expect(share.getByText(ghostEmail)).toHaveCount(0);

  await ownerCtx.close();
  await friendCtx.close();
});
