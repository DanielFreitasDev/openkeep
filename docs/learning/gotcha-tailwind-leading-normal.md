---
name: Tailwind 4's leading-normal is 1.5, not CSS normal
description: Keep sets many labels with line-height normal; Tailwind's leading-normal sets 1.5 and drops the text about 2px, so match Keep with leading-[normal]
type: project
category: gotcha
date: 2026-12-19
---
When Keep's computed style reads `line-height: normal`, write `leading-[normal]`, not `leading-normal`.

**Problem/Context:** in Tailwind 4, `leading-normal` is `line-height: var(--leading-normal)`, which is 1.5. CSS `normal` is the font's own metric: about 1.17 for Roboto. Keep's search cards have Roboto 15 titles and Roboto 13 tile captions, both with `line-height: normal`.

**Why it matters:** with `leading-normal`, the text sat about 2px lower than Keep's inside the same box. That read as a padding or font difference.

**How to apply:** read Keep's `line-height` before choosing a utility. Use `leading-[normal]` for `normal`, and `leading-[Npx]` for pixel values.

**Evidence:** on 2026-12-19 the search card title and the "Listas" caption went from about 1% of pixels differing to 0.00% after the change (`routes/_shell/search.tsx`).
