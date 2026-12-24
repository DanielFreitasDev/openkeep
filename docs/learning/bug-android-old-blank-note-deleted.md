---
name: Only a note that was just made may go for being blank
description: closing any note without text, items, files, labels, reminder or people deleted it for good, old ones too; Keep asks whether the note was made for this screen
type: project
category: bug
date: 2026-12-24
---
**Problem:** the editor threw a blank note away on closing. It did so for every note, so one that had been emptied long ago, or came from another device, was deleted for good by looking at it. A new blank note with a label stayed, on the other hand.

**Cause:** the check looked at what the note holds and not at where it comes from.

**Solution:** only the note that was made for the open screen can go. It is blank without a title, text, items and files; a label, a reminder, a color or people do not count. A locked note never is, because its text is only hidden.

**How to apply:** a rule that deletes needs a test for what it must leave alone. `onlyANoteThatWasJustMadeGoesForBeingBlank` in `WorkspaceTest` and `ContractTest` hold this one.

**Evidence:** measured on both apps on 2026-12-24; versions up to 1.63.0 have the defect.
