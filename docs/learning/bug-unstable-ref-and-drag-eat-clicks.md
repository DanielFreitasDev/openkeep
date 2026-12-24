---
name: Unstable refs and draggable cards swallow clicks
description: An inline ref callback caused a render loop that detached buttons between mousedown and mouseup; draggable wrappers armed native drag
type: project
category: bug
date: 2026-12-18
updated: 2026-12-23
---
Use stable (`useCallback`) ref callbacks for observers, and decide "the press started on a control" from a ref at drag start.

**Problem/Context:** an inline `ref` arrow re-ran on every render, so the ResizeObserver unobserved and re-observed each card, bumping `measureVersion` into a render loop: 120 commits per 2 s while idle. Each commit re-injected the icon SVGs, so the element under the pointer was detached between mousedown and mouseup and no `click` fired. Separately, a draggable wrapper armed native drag when the pointer drifted a few pixels, and `canDrag` runs from whichever registration is current at dragstart.
**Why it matters:** buttons that need two clicks look like flaky hardware, not a bug, and the cause is far from the button.
**How to apply:** keep ref callbacks stable; keep the pressed-on-a-control flag in a ref (`pressedControlRef`); cover card buttons with an e2e click that drifts about 5 px.
**The same loss without a loop (2026-12-23):** `Icon.tsx` built a new `{ __html }` object on every render, and React writes the markup again whenever that object is a new one. Any render between mousedown and mouseup (a label list that had just arrived) replaced the svg under the pointer, and the browser sent no `click`. The object is memoized now, and an icon's svg takes no pointer events. To find such a case, log pointerdown, mouseup and click in the capture phase next to a `MutationObserver` of removed nodes.
**And without a click (2026-12-23):** the callback that put the open note's scroller at its top as it appeared was an inline one in a component the React Compiler skips. React called it again on every render, so a long note went back to its top while one read or wrote at its foot. [What makes the compiler skip a component](gotcha-react-compiler-frozen-reads.md).
**Evidence:** commit 350aff1 (2026-07-28). `pressedControlRef` and `canDrag` in `apps/web/src/components/grid/NotesGrid.tsx`.
