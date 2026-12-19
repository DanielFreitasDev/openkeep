---
name: Restart Vite when a new CSS variable will not apply in dev
description: After heavy HMR churn the JS-wrapped app.css module can stay stale — the utility classes update, the new :root variables never reach the page
type: project
category: gotcha
date: 2026-12-19
---
If a new `--k-*` custom property added to `apps/web/src/styles/app.css` resolves to an empty string in the running dev page, restart the web dev server before debugging the CSS.

**Problem/Context:** new `--k-format-*` tokens were added to `:root` while several components were being edited, during an e2e run against the same dev server. Tailwind emitted the new utilities (`bg-(--k-format-bg)` and the rest), and `/src/styles/app.css?direct` served the new `:root` block. But `getComputedStyle(document.documentElement).getPropertyValue('--k-format-bg')` stayed `""`, even after a reload with the CDP cache disabled. The floating bar rendered transparent and without its shadow, which looked like a code bug.
**Why it matters:** this misleads both visual comparisons and debugging. Restarting Vite fixed it at once, and the property read `#fff`.
**How to apply:** when a token is missing in dev but present in `?direct`, restart `pnpm --filter @openkeep/web dev`. Stop the old server by the process that holds port 5173 (`ss -ltnp | grep :5173`): `pkill` patterns on the command line missed it on 2026-12-19, and the new server then failed on the busy port while the stale one kept serving. Do not edit web files while `pnpm test:e2e` runs: e2e, `pnpm build` and the Docker build all read the working tree, so the gate then validates a mix.
**Evidence:** 2026-12-19, batch 10. An empty computed value before the restart and `#fff` after it, with no source change in between.
