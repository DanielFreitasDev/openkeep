---
name: display grid-lanes support, and how the e2e suite reaches it
description: WebKit ships grid-lanes; Chromium only behind its experimental flag; Firefox not at all (December 2026)
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-19
---
Feature-detect with `CSS.supports('display', 'grid-lanes')`, never by browser.

**Facts (Playwright builds, 2026-12-19):** WebKit 26.5: `display: grid-lanes` and `flow-tolerance` supported. Chromium 151: neither by default; both with `--enable-experimental-web-platform-features`. Firefox 153: no `grid-lanes`; only the older `grid-template-rows: masonry`, behind a pref.

**How to apply:** the `chromium-lanes` Playwright project turns the Chromium flag on for `masonry.spec.ts` (CI runs it); `OPENKEEP_E2E_WEBKIT=1` adds a local `webkit` project (`playwright install webkit` first). `flow-tolerance` defaults to 1em: keep it at 0 so the browser's placement equals the JS engine's (DECISIONS #62).
