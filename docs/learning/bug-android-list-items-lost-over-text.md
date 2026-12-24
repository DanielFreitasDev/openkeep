---
name: The items of a list were lost when the list was text in between
description: the server makes new items with new ids whenever a text becomes a list again; follow the ids to the end of the chain, and never match a row that was just deleted
type: project
category: bug
date: 2026-12-24
---
A list that becomes text has no items on the server any more. When it is a list again, the server makes new ones. The id the device gave an item therefore leads to the server's first id for it, and that one to the next.

**Problem/Context:** the app took only the first of these steps. After a list had been text for the length of a sync, it did not find its own items, took them for deleted, and matched new rows by their position with rows it had deleted a moment before. The older items were gone on the server and, one sync later, on the device. The steps to undo and the caret went with them. The published versions up to 1.62.0 have the same code.

**Fix:** `Account.itemId` goes on until an id leads nowhere, for the sync as well as for the fields of an open note. A row that was deleted leaves the list of what is there at once.

**How to apply:** where an id can be replaced more than once, follow it to the end. Such faults only show if syncs run *between* the changes. A script that types, checks, converts, undoes and syncs in random order finds them within minutes.

**Evidence:** `SyncTest.aListThatWasTextInTheMeantimeStillHasItsItems`. The random script lost items before the fix and none in six runs with it.
