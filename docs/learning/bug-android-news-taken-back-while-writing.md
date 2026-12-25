---
name: Whoever went on writing took back what somebody else had just changed
description: The sync made the server's newest note the base of an edit made on the version before it, so everything new in it (a line, an item, a color) looked as if the user had removed it
type: project
category: bug
date: 2026-12-25
---
A change is sent as the difference between a note and its base. The base has to be the version that was on the screen when the change was made.

**Problem/Context:** `Store.ack` stored the server's answer as the base. When the user had typed on meanwhile, their note still lacked what the answer brought. Compared with that answer the missing line counted as deleted, and the next save deleted it for everybody. The same happened between the answer and the moment the open note showed it. It took two people in one note at the same time; versions up to 1.63.0 have it.
**Fix:** a save names the note it was made of (`Account.save(n, seen)`), and `known()` in `Sync.kt` builds the base from the server's note with whatever the screen did not show yet put back to how it was. The three-way merge then sees news as news.
**How to apply:** hand every new way to change a note both versions, `save(after, before)`. A test needs both windows of time: news during the request, and news between the answer and the screen. The Web app had the twin of this, see [what is typed during a save](bug-typed-during-a-save-was-doubled.md).
**Evidence:** `SyncTest.whatIsWrittenAsNewsArrivesDoesNotTakeThemBack` lost the other person's title and item before the fix.
