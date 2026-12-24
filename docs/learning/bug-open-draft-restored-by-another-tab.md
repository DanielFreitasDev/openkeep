---
name: What another page is still writing, or sending, is not something it left behind
description: A second tab made a note of a half-written draft and sent the first one's queued words again, which the merge put in twice; a page takes over only from one that is gone
type: project
category: bug
date: 2026-12-23
---
Everything the device keeps for "the next start" is also there for the tab that starts now, while the first one is still using it.

**Problem/Context:** the composer mirrored its draft to one key of localStorage, under the id its note would have. The restore ran at every start and at every reconnection, found the draft, and created the note from the words typed so far. When the first tab closed the composer, its own create carried the same id, got a 409 ("already delivered"), and the rest of the text was gone: "half a sen" stayed on the server. The same single key also held only one note, so one the server had refused was lost as soon as the composer was opened again.
The outbox had the same fault. A tab opened offline restored every stored write, those of the open tab among them, and both sent them. Offline edits carry the text they were made on, so the server merged the second copy into what the first tab had typed since: "one one two three". Taking only the outbox apart was not enough, because the draft mirror in localStorage holds the same words and is sent again at the start too.
**Why it matters:** two tabs are common, and so is a connection that drops for a moment; nothing on the screen said that anything was lost.
**How to apply:**
- Everything stored for later names the page that made it: a pending write in its key, a draft and an unmade note in a field. Another page takes it only through `takeOver(page)` (`lib/page.ts`), which succeeds when that page is gone and no other took over first.
- A page is known by the Web Lock it holds for its whole life: the browser releases it however the page ends, which no `pagehide` handler, timestamp or heartbeat guarantees. Over plain http there are no Web Locks: the pages ask one another on a `BroadcastChannel`, and silence for half a second means gone. A frozen tab does not answer.
- What is taken over goes among the page's own writes by the time each was made at, but the editor that is open here never showed those words: what is typed on in it is based on this page's own last text, not on the board's (`madeOn` in `lib/note-mutation-defaults.ts`).
- Do not make one tab wait for another. It was tried, so that two open tabs writing in one note offline would send in the order they typed. Whatever the limit, a sleeping tab held up saves, "Empty trash" ran before the trashing it waited for, and a save made while the other tab closed went ahead of the one that had waited. The merge on the server needs no order for what is added to the other tab's words: it keeps alone the text that has all of the other (`holds` in `packages/shared/src/lib/merge-text.ts`). What still depends on it is declared in DECISIONS #80.
- A list of notes asked for while the outbox drains may be older than a note the outbox has just made. What was left here is judged as it stood when the list was asked for (`leftHere` in `hooks/use-draft-restore.ts`), or that note loses its reminder and people.
- What is owed to a note after it was made (reminder, people) stays in its record until the server has answered. Dropping the record before the request lost them whenever that request failed.
- Every note the server is not known to have keeps a record under its own id until the server has it or it is thrown away. One slot for "the" draft is a slot the next draft takes.
- A 409 on a create proves that the id was delivered, not that these words were.
**Evidence:** `e2e/tests/offline.spec.ts` "a note being composed in one tab is left alone by another" (failed before the fix, 2026-12-23); `e2e/tests/local-first.spec.ts` "words typed offline are sent by their own tab, though another was opened meanwhile" and "what two tabs wrote in turn is kept once"; `lib/page.test.ts`, `lib/local-persist.test.ts`, `hooks/use-draft-restore.test.tsx`; DECISIONS #80.
