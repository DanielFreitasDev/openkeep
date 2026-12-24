---
name: What becomes of a note that changed on two devices follows Keep, without a question
description: Measured with Keep for Android offline against Keep on the web; edits revive a trashed note, deletion for good wins, item texts merge, and OpenKeep's "Review list changes" dialog is gone
type: project
category: decision
date: 2026-12-24
---
The Android app joins changes from two sides by the rules that Keep's own app and server follow. It asks nothing.

**Problem/Context:** the app had a "Review list changes" dialog for checklists changed on both sides, and every other pair it did not expect ended in a 409 that came back with each sync: an edit to a note trashed or deleted elsewhere, a list that had become text, a note trashed and deleted for good before the first sync. The change never left the device, and the screen only said "Changes pending".
**What Keep does (measured 2026-12-24):** the app edited twelve notes with Wi-Fi and data off, the web page changed the same ones, then the app went online. Text or color changed here × trashed there: the note is back on the board with the change. Changed here × deleted forever there: gone. One item's words on both sides: joined, the later device first ("one" + " here" + " there"). Item changed here × deleted there: it is back. Item deleted here × changed there: deleted. Anything changed here × checkboxes shown or hidden there: the change from here is lost.
**Decision:** the same rules, but for the last one, where the change goes into the text. `Merge.kt` is a port of `packages/shared/src/lib/merge-text.ts`; the two gave the same result for 20,000 random cases. Only an answer of the server itself (`code: not_found`) counts as "deleted", never a proxy's 404.
**How to apply:** after a change to `Sync.kt`, cross every kind of change here with every kind of change elsewhere and look for pairs that leave `db.pending()` filled or the two sides different. Twelve by twelve pairs take about four minutes against the lab's server, and found all of these at once.
**Evidence:** `SyncTest.whatChangesOnBothSidesComesTogether`, `MergeTest`; the table in `apps/android/docs/OFFLINE.md`.
