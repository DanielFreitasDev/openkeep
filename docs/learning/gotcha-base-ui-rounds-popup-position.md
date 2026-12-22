---
name: Base UI rounds a popup to whole pixels where Keep keeps the anchor's fraction
description: Keep's menus hang off a fractional foot (366.88); Base UI's Floating UI styles land them on 367, which reads as "rows 1px shorter" in crops
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-22
---
A popup positioned by Base UI (`Menu`, `Popover`) sits on whole pixels. Keep's sits on the anchor's own fraction, so under a note dialog centred on a half pixel the two differ by up to half a pixel.

**Problem/Context:** the audit's finding #20 reported Keep's reminder rows as 36px against OpenKeep's 35px. Keep's rows are 35px: they start at y=454.88, so a crop of the row's box spans 36 pixel rows. OpenKeep's menu was at 367 instead of Keep's 366.88. The same 0.12px shows on every popup opened from the editor (palette, More menu).
- Base UI 1.6 (`utils/useAnchorPositioning`) passes Floating UI's `floatingStyles`, which round by device pixel ratio.
- When a popup is centred, the rounding applies to the position computed from its **fractional** width (383.42, not 383), so a correction derived from `offsetWidth` is off by a pixel for some labels only (Portuguese, not English).
- Correct the leftover fraction with `left` on the (relative) popup, not with a transform: Chrome snaps a border on a fractional `left` to the pixel grid, as it does for Keep's menus, but paints it blurred across two pixels under a fractional `translate`.

**Why it matters:** a crop-size difference looks like a height bug and invites a wrong fix (36px rows). The real residual is a 0.12px offset that changes how the text rasterizes.

**How to apply:** compare boxes, not crop sizes; read `getBoundingClientRect` with decimals. Treat a sub-pixel offset of an editor popup as this residual unless the box itself differs.

**Evidence:** `audit/keep/acct1-pt-light-1440/states/10-reminder-menu.json` (rows 300×35 at y=454.88, 494.88, …) against `openkeep/ok-pt-light-1440` (300×35 at 455, 495, …), 2026-12-19.
