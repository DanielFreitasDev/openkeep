---
name: A finger resting near the left edge of a note pulled the drawer instead of selecting a word
description: the note lies inside the drawer's layout, which takes long touches at its edge; lock the drawer while anything covers the board
type: project
category: bug
date: 2026-12-24
---
`DrawerLayout` lets the drawer peek out when a finger rests on the edge for 160 ms, and cancels the touch for everything else. The edge is as wide as the system's back gesture, about 30 dp, and the text of a note begins at 20 dp.

**Problem/Context:** holding the first word of a line did nothing. With three-button navigation a swipe from the edge opened the drawer over the note.

**Fix:** as in Keep, `LOCK_MODE_LOCKED_CLOSED` while a note or "Edit labels" is open. `openDrawer` still works then, which Ctrl+M needs. A locked drawer does not answer Back by itself, so the app's own `BackHandler` for it has to be added after those of the note: `if (open) BackHandler { … }`, not `BackHandler(open) { … }`.

**How to apply:** try gestures at the very edge of the screen too. `adb shell input swipe 60 Y 60 Y 900` holds a finger there.

**Evidence:** `BoardTest.theDrawerEndsASelectionAndStaysShutUnderANote`.
