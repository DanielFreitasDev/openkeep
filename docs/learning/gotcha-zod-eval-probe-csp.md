---
name: Zod 4 probes eval, which Firefox reports under the strict CSP
description: zod tries Function('') once to decide whether to JIT its parsers; switch it to jitless before anything parses
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-19
---
`apps/web/src/lib/zod-csp.ts` calls `config({ jitless: true })` and is the first import of `main.tsx`. Keep it first.

**Problem/Context:** the production CSP has `script-src 'self'` without `'unsafe-eval'`. Zod 4 decides whether it may compile object parsers by calling `Function('')` inside a try. Chromium stays silent about the refused probe; Firefox logs a CSP violation on every page load (seen on `/login` and the board). Grepping the bundle for `new Function` or `Function(` misses it: the minified call is ``Function(``)`` with a template literal.

**How to apply:** check a CSP report in Firefox, not only Chromium. To reproduce without the server, run Playwright Firefox against `vite preview` and add the `SPA_CSP` header to document responses with `context.route`, listening for `securitypolicyviolation`.

**Evidence:** reproduced on Firefox 153 on 2026-12-19 (`script-src eval` at `index-*.js:11`), gone after the change; `zod-csp.test.ts` asserts jitless and that parsing never calls `Function`.
