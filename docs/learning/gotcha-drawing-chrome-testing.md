---
name: Testing the drawing editor's chrome has five traps
description: A new account tip is pre-dismissed by every spec, Tailwind alpha colours compute to oklab, the hover wrapper carries the opacity, and a Base UI menu closes on a press of its own non-trigger button
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-22
---
When a spec measures the drawing editor or the viewer, expect these five surprises.

**Problem/Context:**
- `signUpFreshUser` dismisses `[...TIP_IDS]`, so a tip added to `TIP_IDS` (here `drawing-space`) is already gone in every spec; a test of the tip itself must `PATCH /api/settings` with `dismissedTips: []` and reload. After "Got it", wait for the PATCH response and for the note editor before reloading, or the reload races the drawing's save and reopens the editor.
- `bg-black/[.83]` computes to `oklab(0 0 0 / 0.83)` in Chromium, not `rgba(...)`; match the alpha with a regex.
- "Remove image" sits in a wrapper with `opacity-0 group-hover/img:opacity-100`; the button itself always reports opacity 1, so assert on its parent.
- A Base UI `Menu` closes on the pointer-down of any element outside its popup, including a sibling button that is *not* its `Menu.Trigger` (the grid's icon button, which opens the same menu as its caret). The click then reopens it. Cancel `onOpenChange(false, details)` when `details.reason` is `outside-press` inside the group's own box, **and** when it is `focus-out` while that press is still down: with the first one cancelled, the menu closes on the focus that leaves it instead (`useOwnPress` in `DrawingChrome.tsx`).
- An inline `<svg>` inside a menu item adds its `<title>` text to the item's text content; keep the svg `aria-hidden` and untitled.

**Why it matters:** each one fails a plausible spec for a reason that looks like a product bug.

**How to apply:** see `e2e/tests/drawing-keep.spec.ts` and `viewer.spec.ts`; Keep's measured boxes are in `docs/parity/MATRIX.md` (DRAW-01, VIEW-01).

**Evidence:** first e2e run of those specs on 2026-12-19 (seven failures, all the causes above); the `focus-out` half on 2026-12-22, when the grid menu opened by its caret reopened on every press of its icon.
