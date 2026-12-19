---
name: Keep centres a tooltip with its whole-pixel width, so bubbles land on half pixels
description: Keep's toolbar tips sit at control centre minus offsetWidth/2, unrounded, under the control's exact foot; the Google bar's own tips (menu, logo, search) wait ~545ms, hang 4px lower and keep 8px off the edge
type: project
category: gotcha
date: 2026-12-19
---
Place a toolbar tooltip at `left = control centre − offsetWidth / 2` and `top = control bottom`, both unrounded. Do not round them to whole pixels.

**Problem/Context:** OpenKeep rounded the bubble's position, believing Keep lands tooltips on whole pixels. The 2026-12-19 audit read Keep's boxes with decimals: a 162.73px bubble under a 34px button at x=360 sits at 295.5, not 295.635 and not 296. Every pair fits `377 − 163/2`: Keep uses the element's integer `offsetWidth`, so an odd width puts the bubble on a half pixel. The top keeps the control's fraction (366.88 under an editor button whose foot is at 366.88).
- The tips of Google's own bar are a different component: Main menu, the logo link and Search show after about 545ms (toolbar tips: about 272ms), 4px under the control, centred on whole pixels and clamped 8px from the window edge (Main menu's bubble sits at x=8), in Roboto 12 weight 500 with 0.8px letter spacing.

**Why it matters:** the text inside a bubble drawn half a pixel over rasterizes differently, so a correct box still differs by hundreds of pixels per tip (the audit's finding #19: median 543 of 2,304 pixels changed, 297 above 40 levels). It looks like a font or antialiasing problem and is not one.

**How to apply:** `components/Tooltip.tsx` does both; mark a control of the Google bar with `data-tooltip-kind="bar"`. Read tooltip boxes with decimals (`getBoundingClientRect`, `toFixed(3)`) before deciding a rounding rule.

**Evidence:** the private visual audit's tooltip capture of keep.google.com in pt-BR, light, 1440px (01-board, 02-drawer-collapsed, 07-editor-open: every toolbar tip fits the rule); the same capture in English (Main menu [8,60], Keep logo [90,62], Search [250,59], Google apps [1312,56], first visible 546–549ms). After the change: see `visual-fixes-after.md` in the same audit folder.
