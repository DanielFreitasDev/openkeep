---
name: Where Base UI puts a popup, and where Keep does
description: Whole pixels against the anchor's fraction, a popup placed again at every change of size and pulled back until it touches its button, and a page that jumps when a popup takes the focus
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-23
---
A popup positioned by Base UI (`Menu`, `Popover`) sits on whole pixels. Keep's sits on the anchor's own fraction, so under a note dialog centred on a half pixel the two differ by up to half a pixel.

**Problem/Context:** the audit's finding #20 reported Keep's reminder rows as 36px against OpenKeep's 35px. Keep's rows are 35px: they start at y=454.88, so a crop of the row's box spans 36 pixel rows. OpenKeep's menu was at 367 instead of Keep's 366.88. The same 0.12px shows on every popup opened from the editor (palette, More menu).
- Base UI 1.6 (`utils/useAnchorPositioning`) passes Floating UI's `floatingStyles`, which round by device pixel ratio.
- When a popup is centred, the rounding applies to the position computed from its **fractional** width (383.42, not 383), so a correction derived from `offsetWidth` is off by a pixel for some labels only (Portuguese, not English).
- Correct the leftover fraction with `left` on the (relative) popup, not with a transform: Chrome snaps a border on a fractional `left` to the pixel grid, as it does for Keep's menus, but paints it blurred across two pixels under a fractional `translate`.

**A dialog centred with a transform loses its fraction too (2026-12-23):** under `translate(-50%)` Chrome drops the box's own fraction of a pixel and the letters land elsewhere. Centre with layout (`fixed inset-0 m-auto h-fit`, a margin), as Keep does.

**Another rule for the side (2026-12-23):** Base UI places a popup again whenever it or the window changes, and flips it when it does not fit. Keep reckons the place once, and differently for each kind (MATRIX MENU-04). `alignOffset` and `sideOffset` may be functions of the sizes, which gives the whole place to the app: `components/UnderButton.tsx`.
- Then switch Base UI's own rules off (`collisionAvoidance: { side: 'none', align: 'none' }`). Left at `'shift'`, its limiter keeps the popup in touch with its anchor: a label panel that opened above its button and got shorter as one typed slid down until its foot touched the button (its top went from 214 to 330px).

**The page jumps to its top when a popup takes the focus (2026-12-23):** until it is placed, the positioner is at 0,0 and transparent. A field in it that is focused on mount (`autoFocus`) makes the browser scroll there. Use `lib/focus-on-open.ts` (`preventScroll`).

**Why it matters:** a crop-size difference looks like a height bug and invites a wrong fix (36px rows). The real residual is a 0.12px offset that changes how the text rasterizes.

**How to apply:** compare boxes, not crop sizes; read `getBoundingClientRect` with decimals. Treat a sub-pixel offset of an editor popup as this residual unless the box itself differs. The palette corrects it with a margin (`PalettePopover.tsx`).

**Evidence:** `audit/keep/acct1-pt-light-1440/states/10-reminder-menu.json` (rows 300×35 at y=454.88, 494.88, …) against `openkeep/ok-pt-light-1440` (300×35 at 455, 495, …), 2026-12-19.
