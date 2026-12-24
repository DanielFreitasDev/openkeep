---
name: A note opened from outside has no board under it
description: from widgets, shortcuts, reminders and links only the note is made; Back ends the window, the arrow makes the board, and the launch screen waits for the note
type: project
category: decision
date: 2026-12-24
---
**Decision:** as in Keep, a note that is opened from outside the app stands alone (`NoteAlone`). Back, Escape and Ctrl+Enter end the window, and the system closes it into the widget it came from. The arrow at the top makes the board at the place where the note is.

**Why:** with a board under it an empty board flashed by before the note, and Back led to the board instead of back.

**What it takes**
- The launch screen stays until the note is on the stage, and the account is read before `setContent`: the first frame takes time as well.
- The activity is made anew when the device turns, so what is saved has to say that the note is alone.
- While the back gesture is held nothing may move, because there is nothing to go back to in this window.

**How to apply:** new ways into the app use the addresses in `Integrations.kt` and get this for free. A test for "there is no board" has to look for the view itself: UiAutomator does not see a board that is out of reach either.

**Evidence:** filmed on both apps in six ways of leaving; `whoOpensANoteFromOutsideGoesBackThere` in `WorkspaceTest`.
