---
name: Turning the device closed the screen of a note's people
description: saved state comes back before the notes are read again; a missing note means nothing while the board is loading
type: project
category: bug
date: 2026-12-24
---
**Problem/Context:** the collaborators' screen closed when the device was turned, and took with it what had been typed. Its own state was saved correctly, and its tests turned it without losing anything.

**Cause:** `Workspace` closes the screen when its note is gone. After a turn the list of notes is empty until the database has been read, so every note is "gone" for a moment.

**Fix:** act on a missing note only when `loading` is over.

**How to apply:** whatever is kept in `rememberSaveable` and names a note, a label or an account meets an empty list first. Test it by recreating `MainActivity` twice, not the screen alone: the second time shows whether what was restored is saved again.

**Evidence:** `WorkspaceTest.turningTheDeviceKeepsThePeopleOfANoteOnTheScreen` fails without the fix. The Web app has [the same trap](bug-deep-link-closed-on-local-copy.md).
