---
name: Tablets have Keep's two panes, made by a view of our own
description: AndroidX's sliding pane with a draggable divider is not published, so TwoPanes rebuilds what Keep does with it; a note is open in one window only
type: project
category: decision
date: 2026-12-25
---
From 840 dp of width on a device with a smallest width of 600 dp, the open note has a pane beside the board, as in Keep.

**Problem/Context:** Keep uses `SlidingPaneLayout` with a divider that can be dragged. The published version 1.2.0 has none.
**Decision:** `TwoPanes` in `Panes.kt` measures, moves and fades like it, and `NoteStage` has two forms: `CoverStage` for a note over the board and `PaneStage` for one beside it. Resources decide which one a window gets, never the kind of device. Only what somebody chooses for the divider is kept, not what the app does to bring a note into sight.
**Windows:** a note can be opened in a window of its own. It is open in no more than one window (`NoteWindow`), because two editors of the same note would write over each other. All windows of the app share one process, so they tell each other directly.
**How to apply:** run the instrumented tests at the size of a phone and of a tablet. `TabletTest` only runs where a note is beside the board. If AndroidX publishes the divider, compare it with Keep before replacing this one.
**Evidence:** positions, columns, motion and the order of Back measured on Keep 5.26.501, 2026-12-24 and 2026-12-25.
