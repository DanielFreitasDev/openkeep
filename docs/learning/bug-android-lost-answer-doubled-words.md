---
name: A request whose answer got lost made one's own words pass for somebody else's
description: The sync kept the old base until the end, so words already on the server were merged with their own correction ("one hello helo") and new list items were made twice; the base now remembers what was sent last
type: project
category: bug
date: 2026-12-24
---
A change can reach the server while its answer does not reach the device. The next sync has to know its own words there.

**Problem/Context:** the state that a change is compared with (`base` in the `notes` table) moves on only when the whole change has gone through. If the connection dropped after the text had arrived and somebody corrected a word meanwhile, the server saw a base, its own newer text and the device's newest one, and kept both versions of the word. For a new list item the search went by its exact position, index included: with a line added above, the item was made a second time.
**Fix:** before words are sent, `Store.sending` puts them into the base under `_sent`. `JSONObject.arrived` takes those that the server has by then as the base. New items are found by the end of their position, which is the id from this device.
**How to apply:** test it with an OkHttp interceptor that lets the request through and then throws. The web had the same problem in another place, see [what is typed during a save](bug-typed-during-a-save-was-doubled.md).
**Evidence:** `SyncTest.whatWasSentIsKnownAlsoIfTheAnswerGotLost` fails without either part.
