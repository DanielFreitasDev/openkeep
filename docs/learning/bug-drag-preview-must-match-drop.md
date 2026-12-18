---
name: A drag preview must show only drops the order can deliver
description: Masonry previews that repacked, and index math that counted the dragged row, made drops land somewhere other than shown
type: project
category: bug
date: 2026-12-18
---
A drop stores only an item's position in the order; the preview may only show slots that position can produce, and slot math runs on the list with the dragged item lifted out (`dropSlot`).

**Problem/Context:** three related bugs. Repacking the masonry on every pointer move was chaotic, because greedy shortest-column packing re-picks columns for many cards after a one-slot change; the fix precomputes the slots at dragstart, and the drop follows the shown gap, not the pointer. In checklists, the on-screen index included the dragged row while `positionAtIndex` expects the row lifted out, so every slot below the start was off by one (upward drags worked, which made it look half-working). Skipping ticked rows that render inline also produced the wrong neighbours.
**Why it matters:** any new reorderable surface (labels, list items, grid) repeats this arithmetic.
**How to apply:** reuse the pure `dropSlot` in `apps/web/src/lib/reorder.ts`, computed over the group actually rendered, instead of open-coding the conversion.
**Evidence:** commits c41176e and a6cc9e5 (2026-07-30) and 62c6f87 (2026-08-05). `dropSlot` used by `apps/web/src/components/notes/Composer.tsx`; grid drag in `NotesGrid.tsx`.
