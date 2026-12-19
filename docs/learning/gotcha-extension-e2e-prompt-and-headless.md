---
name: Testing the browser extension: the permission prompt, the menus and headless Chromium
description: Playwright cannot click the browser's permission prompt, native context menu or shortcut, and the bundled headless shell cannot load extensions
type: project
category: gotcha
date: 2026-12-19
---
The extension e2e (`e2e/tests/extension.spec.ts`, project `extension`) loads a **test build** (`node apps/extension/scripts/build.mjs --e2e`, output `dist-e2e/`) and launches Chromium with `channel: 'chromium'`.

**Problem/Context:** three things block a straight end-to-end run of an MV3 extension. (1) `chrome.permissions.request` opens a native browser prompt that no automation reaches, so the options page would hang on any origin not already granted. (2) The native context menu and the keyboard shortcut are not page UI. (3) Playwright's default headless is the *headless shell*, which does not load extensions; the full browser in new headless mode does (`channel: 'chromium'`, `headless: true`).
**Why it matters:** a green run does not prove the real permission prompt. The test build declares `host_permissions` for `localhost` and `127.0.0.1` (no port: a pattern without a port matches every port) so `permissions.contains` is already true, and it exposes the menu and shortcut handlers on the worker's `globalThis.__openkeepTest`, compiled in only when `__E2E__` is true (esbuild `define` plus `minifySyntax` drops the dead branch from release builds; a unit test asserts it).
**How to apply:** keep the prompt as a manual check per release (docs/EXTENSION.md). Never use the test build for anything but e2e. To exercise failures through the UI, use origins the test build already grants.
**Evidence:** `extension.spec.ts` passes 9/9 against the local stack; probing `request.allHeaders()` showed extension fetches carry `Origin: chrome-extension://…` **and** `Sec-Fetch-Site: none`, which the server's cross-site guard (`apps/server/src/plugins/security.ts`) accepts because it checks `Sec-Fetch-Site` first. A browser that sent only `Origin` would get a 403, which the extension maps to a "refused as cross-site" message (unverified for Firefox).
