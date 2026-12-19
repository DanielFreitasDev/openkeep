---
name: Renaming a roadmap item changes its parity uid unless it is pinned
description: The parity generator keys roadmap uids by title slug; pin the new slug in overlay.json roadmapUids or parity:verify reports baseline-missing
type: project
category: gotcha
date: 2026-12-19
---
`pnpm parity:generate` assigns roadmap uids (`RD09`…) by the slug of the checkbox title, remembered in `docs/parity/id-map.json` (`roadmapSlugs`).

**Problem/Context:** correcting the RD09 title ("above ~400 cards" → "from 60 cards") made the generator see a new item: it got `RD48`, and `parity:verify` failed with `baseline-missing [RD09]`.
**How to apply:** after renaming a roadmap title, add `"roadmapUids": { "<new-slug>": "RD09" }` to `docs/parity/overlay.json` (read by `assignRoadmapUids` in `scripts/parity/lib/inventory.mjs`), then run `pnpm parity:generate` and `pnpm parity:verify`. Restore `id-map.json` from git first if a generation already reassigned the uid.
**Evidence:** `scripts/parity/lib/inventory.mjs` `assignRoadmapUids(items, previous, pinned)`; with the pin, the 2026-12-19 run kept RD09 and verify passed.
