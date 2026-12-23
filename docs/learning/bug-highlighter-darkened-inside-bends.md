---
name: The highlighter darkened the inside of bends, more so when the machine was busy
description: Cutting a stroke by the sum of its turns depends on the pace of the mouse events; Keep lays the inside of a bend once until the inner edge is 1.25 widths from where it turned back
type: project
category: bug
date: 2026-12-23
---
`flatStroke` (`packages/shared/src/lib/ink.ts`) starts another coat of a bend where the inner edge has got 2.5 half-widths away from where the bend sent it back, not after so many degrees.

**Problem/Context:** a translucent stroke is painted in stretches, one coat each. A stretch used to end once its turns added up to more than 90°. A mouse that reports unevenly makes the ink wobble in a corner, the wobble adds up, and the cut fell inside the corner: a darker patch there. The browser test passed on a quiet machine and failed on a busy one. Any bend sharper than 90° had the patch at every pace, which no test drew.
**How it was measured:** 44 strokes on keep.google.com (bends of 45° to 172°, curls, U-turns, scribbles) with their pointer events recorded, replayed through both rules, and compared pixel by pixel as the number of coats: 20,939 pixels off before, 778 after, of 406,000.
**How to apply:** feed ink code uneven event times, not only the even ones a loop gives; when a drawing test fails only under load, suspect the geometry before the test.
**Evidence:** `ink.test.ts` › "paints a corner once however unevenly it is drawn" and "starts the second coat of a sharp bend where Keep does, past its point" fail with the old rule; `docs/parity/MATRIX.md` DRAW-07.
