---
name: Measure Keep's layout scrolled to the top, with scrollbars hidden
description: A reload restores the last scroll offset and Keep sizes some boxes from the window, scrollbar included; both skew side-by-side geometry
type: project
category: gotcha
date: 2026-12-19
---
Measure keep.google.com (and OpenKeep beside it) after a reload with `window.scrollTo(0, 0)`. Hide the scrollbars with the CDP call `Emulation.setScrollbarsHidden({ hidden: true })`, then compare.

**Problem/Context:** the first narrow-width probes put Keep's composer at y=72 or 80 at some widths and at y=96 at others. That suggested a width-dependent margin that does not exist: Chrome had restored the previous scroll offset on reload, clamped to each width's page height. Separately, the classic 12px desktop scrollbar made Keep's narrow numbers inconsistent, because Keep sizes the composer and the narrow column from `innerWidth`, scrollbar included. At 480px its cards end 4px past the page and the page scrolls sideways. With the scrollbar hidden, window and page agree, and every rule reduced to clean numbers: composer 32px under the header, cards and composer at `width − 96` below 600px.
**Why it matters:** a wrong rule built from a skewed probe ships as a parity "fix". The same thing happens with Keep's narrow-width state: after a narrow resize Keep keeps the collapsed drawer until a reload, so each width needs a fresh load.
**How to apply:** in any probe, load each width fresh, call `window.scrollTo(0, 0)` before reading a box, and hide scrollbars through the DevTools protocol, on both apps alike. Read the same elements by role or text on both sides, and record the window size, the scroll offset and the scrollbar mode with every number. Report a desktop-scrollbar difference as a deviation, not as a layout rule.
**Evidence:** 2026-12-19. At 700/768/1024px with `scrollY` recorded as 0, Keep's composer sits at 96px. The earlier 72/80 readings came from restored offsets. With overlay scrollbars at 480/560/599px, both composer and cards measure `[88, …, width − 96]`.
