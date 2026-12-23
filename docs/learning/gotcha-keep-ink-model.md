---
name: Clean test strokes hide how Keep's ink works
description: Keep draws through a spring model, so straight lines and slow circles fit several wrong models; replay a trembling, looping stroke before trusting a fit
type: project
category: gotcha
date: 2026-12-22
---
Fit the ink against a stroke drawn like handwriting (quick loops, whole-pixel tremor, speed that comes and goes), not only against ruled lines.

**Problem/Context:** ruled lines and a slow circle said Keep joins the raw pointer positions with no smoothing at all, and that the pen's width depends on plain speed. Both fitted 40 strokes to within a pixel, and both were wrong. On quick loops Keep's line comes out much smaller than the hand's path and two to three times thinner than that model.
- The position is a weight pulled by a spring: `a = (pointer − p) / (11/32400) − 72·v`, stepped at 180 Hz or more, with the pointer interpolated between events. These are the defaults of Google's ink-stroke-modeler, and they put the line on Keep's pixels.
- The pen's speed is that weight's, reduced in tight turns: `|v|·exp(−(0.038·ω)²/2)`, ω in rad/s. No moving average fits: the zigzag needs the speed back within a leg, and the loops need it gone at the same frequency.

**How to apply:** record the page's own `pointerdown/move/up` events (time, x, y) while a script draws on Keep, replay them through `startInk`, draw both at DPR 1 and compare pixels. Fit on the picture itself when strokes overlap. Compare the amount of ink as well as the edges.

**Evidence:** on one cursive pen stroke, pixels off by more than 128/255 went from 5 200 with the unsmoothed model to 7. `docs/parity/MATRIX.md` DRAW-07 has the totals; the constants are in `apps/web/src/lib/ink-stroke.ts`.
