---
name: A missing translation falls back to English without a sound
description: fallbackLng hides a key the active language lacks; the missing-key warning and the parity test are what catch it, and plural `_many` has its own rule
type: project
category: gotcha
date: 2026-12-19
---
With `fallbackLng: 'en'`, a key absent from `es` or `pt-BR` renders the English text and logs nothing.

**Problem/Context:** i18next only reports a missing key when `saveMissing` is on and a `missingKeyHandler` is set. `initI18n` now sets both, logging `[i18n] missing key ns:key` through `console.warn`; the Spanish e2e walk (`e2e/tests/locale-es.spec.ts`) fails on that line.

**Plurals:** `Intl.PluralRules` gives es and pt `one`, `many` and `other`, where `many` is only exact millions. i18next falls back to `_other` when `_many` is missing, so the parity test treats `_many` as optional and `plurals.test.ts` proves the lookup resolves at 1,000,000. The Spanish files still carry `_many` with the "de" Spanish needs ("1 000 000 de notas").

**How to apply:** a new locale is a folder plus one `LOCALES` entry in `apps/web/src/i18n/locales.ts`; run `pnpm --filter @openkeep/web test parity`. What is Keep's Spanish and what is a free translation is listed in `docs/i18n/es-status.md`.

**Evidence:** removing `emptyStateTrash` from `es/trash.json` failed the Spanish e2e walk and the parity test (2026-12-19).
