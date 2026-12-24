---
name: A draft another page is still writing is not one that was left behind
description: Opening a second tab, or a connection that came back, made a note of a half-written composer draft; what was typed next was refused as a duplicate and lost
type: project
category: bug
date: 2026-12-23
---
Everything the device keeps for "the next start" is also there for the tab that starts now, while the first one is still using it.

**Problem/Context:** the composer mirrored its draft to one key of localStorage, under the id its note would have. The restore ran at every start and at every reconnection, found the draft, and created the note from the words typed so far. When the first tab closed the composer, its own create carried the same id, got a 409 ("already delivered"), and the rest of the text was gone: "half a sen" stayed on the server. The same single key also held only one note, so one the server had refused was lost as soon as the composer was opened again.
**Why it matters:** two tabs are common, and so is a connection that drops for a moment; nothing on the screen said that anything was lost.
**How to apply:**
- A record says which page is writing it (`openIn: PAGE`), and is taken only when that page is gone. A page is known by the Web Lock it holds for its whole life (`lib/page.ts`): the browser releases it however the page ends, which no `pagehide` handler, timestamp or heartbeat guarantees. Over plain http there are no Web Locks, and a page counts as gone.
- Every note the server is not known to have keeps a record under its own id until the server has it or it is thrown away. One slot for "the" draft is a slot the next draft takes.
- A 409 on a create proves that the id was delivered, not that these words were.
**Evidence:** `e2e/tests/offline.spec.ts` "a note being composed in one tab is left alone by another" (failed before the fix, 2026-12-23); `hooks/use-draft-restore.test.tsx`; DECISIONS #80.
