---
name: A view inside an AndroidView that asks for a layout while the insets are told is forgotten
description: the board stayed empty after coming back from another section; Compose never hears of the request, so the interop view has to pass it on
type: project
category: bug
date: 2026-12-24
---
In every frame with new insets the system measures the window, tells the insets, measures again and only then lays out. A view that asks for a layout while it hears the insets marks its parents up to the first one that is already marked. Below a Compose `AndroidView` that is the interop view itself: it has been measured but not laid out. Compose, which places that view, is never told, and the request waits until something else moves.

**Problem/Context:** coming back from the Archive, the board sometimes stayed empty. The list had asked for a layout and never got one. It happened every time in the instrumented tests on Android 8, and never by hand.

**Fix:** `BoardView.dispatchApplyWindowInsets` asks its parent for a layout if a child still waits for one.

**The same gap for popups:** a `PopupWindow` that hangs from a view inside the `AndroidView` is placed at once, but Compose lays that view out later, and nobody moves the popup then. The suggestions of a note covered the line that was being written. `Suggestions.show` gives the view its size itself with `layout()`.

**How to apply:** a large view tree inside `AndroidView` needs the same override if anything in it changes its padding or margins with the insets. When a view shows nothing, look at `isLayoutRequested` of its parents: the chain breaks where the request was lost.

**Evidence:** `BoardTest.whatTheInsetsMoveIsLaidOut` repeats such a frame step by step and fails without the override. `NoteTest.suggestionsHangFromTheLineRatherThanOverIt` does so for the popup.
