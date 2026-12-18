---
name: The strict CSP exists only in production
description: Vite dev serves no CSP, so inline scripts and blob:/data: resources work in dev and break once the server serves the built SPA
type: project
category: gotcha
date: 2026-12-18
updated: 2026-12-18
---
Check any new inline script, `blob:`/`data:` URL or external resource against the production CSP in `apps/server/src/plugins/static.ts`, and test it against a production build.

**Problem/Context:** the server serves the built SPA with a strict CSP (`script-src 'self'`, `font-src 'self'`, an `img-src` allowlist); the Vite dev server has none. Three bugs shipped this way: the inline theme bootstrap was blocked, so dark mode never applied on load; composer image previews (`URL.createObjectURL`) were blocked until `img-src` gained `blob:`; and Vite inlined the six smallest Roboto subsets as `data:` fonts, which `font-src 'self'` refused (six console errors per load, fallback glyphs for those ranges) until `build.assetsInlineLimit` stopped inlining fonts.
**Why it matters:** these bugs are invisible during development and in the whole e2e suite: the default project runs against the Vite dev server, and the `pwa` project against `vite preview`, which does not send the CSP header either (Fastify does, in production).
**How to apply:** keep scripts external (as `apps/web/public/theme-init.js` does), extend the CSP deliberately, and verify with the server itself in production mode serving `apps/web/dist` (see [running a production build locally](gotcha-local-production-run.md)), watching the console for "Refused to load".
**Evidence:** commits 5c90eab (2026-07-29) and 3fd9db3 (2026-07-30). `SPA_CSP` in `apps/server/src/plugins/static.ts`. Fonts: found by the 2026-12-18 audit in Chromium, Firefox and WebKit; after the fix the built CSS holds no `data:font` URI and a production page load logs no console error (`assetsInlineLimit` in `apps/web/vite.config.ts`).
