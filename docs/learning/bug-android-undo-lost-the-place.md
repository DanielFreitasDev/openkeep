---
name: Undo put an archived note at the top instead of where it was
description: The server moves a note to the top when pin or archive changes, or it is restored, unless the request says where the note goes; a client that undoes has to send the old position
type: project
category: bug
date: 2026-12-25
---
`patchNoteState` on the server computes `position = patch.position ?? (pinned or archived changed ? top : same)`, and `restoreNote` does the same. A client that leaves the position out gets the top, also when it only takes a change back.

**Problem/Context:** "Undo" after archiving, pinning or deleting left the note at the top of the board. Several notes archived at once also came back in another order than they had, and cards moved twice: once on the device and once more after the sync.
**What Keep does (measured 2026-12-25):** pinning, unpinning, archiving and restoring from the board put the chosen notes at the top in the order they had, whichever was chosen first. Notes that are pinned already stay where they are when others are pinned with them. Undo restores the exact places. The pin of an open note changes no place.
**Fix:** the device decides. `Position.kt` computes the place like `packages/shared/src/lib/fractional.ts`, `Undo` puts the old one back, and `Sync.kt` always names the place when the server would otherwise choose one. Only a new note leaves it to the server, because two devices could give theirs the same place.
**Evidence:** `BoardOrderTest`, `SyncTest.aNoteStaysWhereItWasPutHere` and `WorkspaceTest.whatIsMovedGoesToTheTopInItsOrderAndUndoPutsItBack`.
