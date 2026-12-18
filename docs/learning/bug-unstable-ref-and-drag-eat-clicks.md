---
name: Unstable refs and draggable cards swallow clicks
description: An inline ref callback caused a render loop that detached buttons between mousedown and mouseup; draggable wrappers armed native drag
type: project
category: bug
date: 2026-12-18
---
Use stable (`useCallback`) ref callbacks for observers, and decide "the press started on a control" from a ref at drag start.

**Problem/Context:** an inline `ref` arrow re-ran on every render, so the ResizeObserver unobserved and re-observed each card, bumping `measureVersion` into a render loop: 120 commits per 2 s while idle. Each commit re-injected the icon SVGs, so the element under the pointer was detached between mousedown and mouseup and no `click` fired. Separately, a draggable wrapper armed native drag when the pointer drifted a few pixels, and `canDrag` runs from whichever registration is current at dragstart.
**Why it matters:** buttons that need two clicks look like flaky hardware, not a bug, and the cause is far from the button.
**How to apply:** keep ref callbacks stable; keep the pressed-on-a-control flag in a ref (`pressedControlRef`); cover card buttons with an e2e click that drifts about 5 px.
**Evidence:** commit 350aff1 (2026-07-28). `pressedControlRef` and `canDrag` in `apps/web/src/components/grid/NotesGrid.tsx`.
