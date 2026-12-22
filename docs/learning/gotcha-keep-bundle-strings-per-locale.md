---
name: Keep's JS bundles are minified per language
description: Reading a localized Keep string from its loaded JS needs anchors without minified identifiers, and minified lines break in different places per language
type: project
category: gotcha
date: 2026-12-19
---
Keep serves one JS bundle per language (`…/k=apps-notes.n.<lang>.<build>…/rs=<hash>/m=n`; the viewer is `m=n_v`). The `rs` hash differs per language, so another language's bundle cannot be fetched by editing the URL. Within the same build the code shape is the same, but the minified identifiers are not (`new re(…)` in English is `new qe(…)` in Portuguese), and long lines wrap at different places.

**What worked:** in the account's language, collect every script with CDP `Debugger.scriptParsed` and `Debugger.getScriptSource`, remove the line breaks (minified code breaks only between tokens), save the sources, then match on string-free code shape with identifiers wildcarded, e.g. `([A-Za-z0-9_$]+)\(a,"IMAGE",!0\)\?"([^"]*)"`. Patterns that hard-coded an English identifier found nothing in the Spanish window, which then had to be reported as not captured.
**Also learned:** Keep's image viewer (`m=n_v`) is not translated — "Showing viewer.", "Close", "Print", "Zoom in" in Portuguese and Spanish too — while the main bundle is.
**Evidence:** residual media probes, 2026-12-19 (English, Portuguese and Spanish accounts); `docs/parity/keep-strings/` provenance "Keep … bundle".
**How to apply:** save the sources during the language window; one window per language switch is the budget.
