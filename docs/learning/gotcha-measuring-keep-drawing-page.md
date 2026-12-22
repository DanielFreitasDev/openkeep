---
name: Driving Keep's drawing page has four traps
description: The tool in hand toggles its own panel, a spare Escape leaves the page and saves a blank drawing, two DevTools clients disturb each other, and the bar's outline belongs to the pointer
type: project
category: gotcha
date: 2026-12-22
---
A script that measures Keep's drawing editor over the DevTools protocol must check, before every press, that the paper is still under the pointer.

**Problem/Context:**
- The main button of the tool already in hand opens and closes its colour and size panel. Pressing it and then the caret opens the panel and shuts it again, so the next press, meant for a size, draws a dot on the paper and every stroke keeps the default size.
- Escape closes an open panel. With none open it leaves the drawing, which **saves a blank note**, and every later press lands on the board. Closing the browser tab, on the other hand, keeps nothing.
- Two DevTools clients on one browser both attach to every page. A script that emulates a colour scheme flips it under the other one, and captures come out dark at random. Run one script per browser, or give each its own.
- The 1px outline round a tool belongs to the pointer (and to keyboard focus), not to an open panel. A capture taken right after a click shows both and suggests the wrong rule. Move the pointer away before the capture, and read the rule from the page's own stylesheet.

**Why it matters:** the first two wrote notes to the reference account and produced thickness tables that looked plausible and were all wrong.

**How to apply:** compare `document.elementFromPoint` with the ink canvas for every point of a planned stroke and stop when it differs. After picking a size, check that the panel had opened before the press.

**Evidence:** 2026-12-22: three blank drawings left on the test board by one run; after the guards, no stray note and a thickness that changed with the size.
