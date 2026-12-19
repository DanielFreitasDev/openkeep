---
name: Keep's 440px page, scrollbars and the viewport meta in tests
description: How to compare Keep's sideways-scrolling 440px page in headless Chromium, and why the viewport meta needs no change for phones
type: reference
category: gotcha
date: 2026-12-19
---
Keep's overflow numbers (62px at 390, 13 at 439, 12 at 440, 11 at 441) were measured with a 12px classic scrollbar; headless Chromium hides scrollbars, so a Keep viewport of V is a viewport of V − 12 in `narrow.spec.ts`.

**Problem/Context:** NARROW-08 asks for Keep's 440px minimum page. Comparing raw viewport widths gives numbers that are 12px off, and the phone behavior is easy to misjudge.
**Why it matters:** the equivalent widths (378/427/428/429) reproduce Keep's overflow exactly; testing 390/439/440/441 raw only proves `440 − width`.
**How to apply:**
- Hold the page with `.keep-page { min-width: 440px }` on the shell root; the header and rail are `position: fixed` and stay on the window, as in Keep.
- With Playwright `isMobile` emulation, our viewport meta and Keep's (with `maximum-scale=2.0`) give the same result: `innerWidth` 441, `clientWidth` 390, scale 1. Dropping `initial-scale` is what makes the page zoom out to fit (scale 0.89), and it is not what Keep does. So the meta stays; `maximum-scale` is not copied (WCAG 1.4.4).
**Evidence:** probe with a 440px-wide block under four meta variants at 390x844, DPR 3; `narrow.spec.ts` "on a touch phone". Decision #69.
