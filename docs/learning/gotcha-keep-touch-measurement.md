---
name: Measuring Keep on a touch screen: emulate before loading, and hold a real touch for a long press
description: Keep's card controls follow script, not hover media queries; touch emulation has to be on before the page loads, and Playwright has no long press, so a CDP touch with a hold stands in for it
type: project
category: gotcha
date: 2026-12-19
---
To see what keep.google.com does on a touch screen, open a fresh tab, turn touch emulation on before the first navigation, and drive taps and long presses through CDP touch events. Measured that way at 1280 and 1440px, Keep hides a card's pin, select mark and toolbar until the card holds the focus, and both a tap and a 1s long press open the note.

**Problem/Context:** the shared test Chrome reports `(hover: none)` on its virtual display, yet Keep still hides the card's controls until a mouse hovers: its reveal is script-driven and ignores the media query. Touch emulation turned on after load leaves the page's input setup as it was. Playwright offers `tap()` but no long press; dispatching `pointerdown`/`pointerup` events by hand produces no browser click, so it cannot show what a real press leads to.
**Why it matters:** OpenKeep had shown the controls on every screen without hover (an unmeasured guess) and selected on a long press at every width; both differed from Keep.
**How to apply:** `Emulation.setTouchEmulationEnabled`, `Emulation.setEmitTouchEventsForMouse` and `Emulation.setEmulatedMedia` (hover none, pointer coarse) before `goto`; a long press is `Input.dispatchTouchEvent` `touchStart`, a wait, then `touchEnd` (Chrome still fires the click after a 1s hold). Keep a touch away from the toolbar row: once a card has the focus its buttons are live under the finger (a stray press there opened Keep's reminder menu once). The phone layout's long-press selection stays an OpenKeep extra (`mobile.spec.ts`).
**Evidence:** probes of 2026-12-19 (Keep: rest opacity 0 for the three controls, tap and long press both `#NOTE/<id>`); `e2e/tests/touch-cards.spec.ts` uses the same CDP hold. A physical touch screen was not tried.
