import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * Axe reads computed colors, so a surface caught mid-fade reports a blended
 * foreground and trips the contrast rule — the way this shows up in a report is
 * unmistakable: the failing nodes carry greys that are in no palette, the muted
 * token part of the way to the paper behind it.
 *
 * Asking once whether `getAnimations()` is quiet is not enough, which is what
 * used to make this spec flaky under load: these screens animate on mount (the
 * search panel's sections come in one after the other for up to ~700ms, the
 * editor morphs out of the card), and a check that runs before the animation
 * has been registered sees an empty list and passes *before* the fade begins —
 * the report then names greys that are in no palette. So quiet has to hold
 * across several consecutive frames, and anything found in between is waited
 * out; the callers help by asserting something on the new screen first, which
 * is what proves it mounted.
 * Looping animations (the sync spinner) never finish and are excluded; the
 * deadline keeps a restarting one from hanging the test.
 */
export async function settleAnimations(page: Page) {
  await page.evaluate(`(async () => {
    const deadline = performance.now() + 3000;
    const running = () =>
      document
        .getAnimations()
        .filter(
          (a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity,
        );
    for (let quietFrames = 0; quietFrames < 6 && performance.now() < deadline; ) {
      const pending = running();
      if (pending.length === 0) {
        quietFrames++;
        await new Promise(requestAnimationFrame);
      } else {
        quietFrames = 0;
        await Promise.all(pending.map((a) => a.finished.catch(() => undefined)));
      }
    }
  })()`);
}

export async function expectNoSeriousViolations(page: Page, context: string) {
  await settleAnimations(page);
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .exclude('.tiptap') // contenteditable internals are ProseMirror-managed
    .analyze();
  const serious = results.violations.filter(
    (v: { impact?: string | null }) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(
    serious,
    `${context}: ${serious.map((v: { id: string; nodes: unknown[] }) => `${v.id} (${v.nodes.length})`).join(', ')}`,
  ).toEqual([]);
}
