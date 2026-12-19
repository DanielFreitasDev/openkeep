---
name: Keep's text hides look-alike characters, and Playwright's name match cannot see them
description: U+202F before AM/PM, U+00A0 in Spanish shortcut help, U+2019 apostrophes; exact getByRole still trims and collapses whitespace, so compare names read from Chrome's accessibility tree
type: project
category: gotcha
date: 2026-12-19
---
Keep's strings carry characters that look like ASCII but are not, and the usual test tools treat them as equal.

**Problem/Context:** Keep's English times have a narrow no-break space before AM/PM ("Edited 10:06\u202fAM", "6:00\u202fPM": Chrome's ICU output), which date-fns' `p` pattern does not produce (ASCII space). Keep's Spanish shortcut descriptions use U+00A0 ("Mayús\u00a0+\u00a0j"), and its offline announcement a U+2019 apostrophe. Playwright's `getByRole(..., { name, exact: true })` still normalizes whitespace, so it finds an element whose name differs only in those characters and an assertion built on it passes.

**Fix:** times go through `LocaleDef.clock` (`h:mm\u202fa` for English) in `apps/web/src/i18n/locales.ts`. Literal checks locate the element with Playwright, then read the name Chrome computed (`DOM.querySelector` + `Accessibility.getPartialAXTree` over a CDP session) and compare it with `scripts/parity/text-compare.mjs` (`e2e/tests/keep-strings.spec.ts`); the i18n values are compared the same way in `apps/web/src/i18n/keep-strings.test.ts`.

**Also:** Keep ignores `?hl=`; another language needs the Google account's language setting. Keep's own wording is inconsistent and is mirrored as is (es "Nota nueva con dibujo" beside "Nueva nota con imagen", es Settings heading "Compartida con", pt-BR "Download" in English in version history).

**How to apply:** copy Keep's strings from captures programmatically, never retype them; add them to `docs/parity/keep-strings/<lang>.json`.

**Evidence:** V6 text captures (2026-12-19); the reference builder asserted every string against the capture pool; `firstDifference('10:06\u202fAM', '10:06 AM')` reports U+202F at index 5.
