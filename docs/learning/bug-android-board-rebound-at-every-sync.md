---
name: Every sync drew all cards anew, also without news
description: the board tells notes apart by identity, and a sync read all of them from the database again; keep the old object when nothing changed
type: project
category: bug
date: 2026-12-24
---
The board decides which cards to bind by comparing objects, which is cheap. After every sync the notes were read from the database again, so each one was a new object and every card was bound again, with its pictures.

**Fix:** `renewed()` in `Model.kt` keeps the old object for a note that reads the same, and the old list if all do.

**How to apply:** notes in memory are never changed in place, or the comparison says nothing. Use `cloneNote()` first.

**Evidence:** `BoardOrderTest.aSyncWithoutNewsLeavesTheBoardAlone`.
