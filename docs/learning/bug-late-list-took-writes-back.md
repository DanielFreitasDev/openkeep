---
name: A list asked for before a write and answered after it takes the write back
description: GET /api/notes answered from before a write replaced the corpus and undid what had been typed, archived or created meanwhile; React Query does not guard against it
type: project
category: bug
date: 2026-12-23
---
What changed on the device between asking for the list of notes and getting it must win over the list (`lib/notes-in-flight.ts`).

**Problem/Context:** the server read the list, a write was made and acknowledged, and then the list arrived, still without the write. Queued writes are laid over every corpus, but this one was no longer queued: the answer had come. The words went back, the archived note returned to the board and a new note vanished, until the next refetch. The window is as long as the list takes, so it shows on a slow network, at boot and on every refocus.
**Why it matters:** it reads as "my edit was lost" and heals itself a minute later, so nobody can reproduce it.
**How to apply:** `awaitList(qc)` is called as the list is requested; what it returns merges the answer: every note that changed here since then stays as it is here, and the list is asked for again when it knew something of one of them that the device did not. A new corpus-wide query needs the same treatment (`labels` and `settings` do not have it).
**Evidence:** `e2e/tests/sync.spec.ts` "a list of notes that comes late takes nothing back" and `lib/notes-in-flight.test.ts`; a probe on the version published before showed the same loss (2026-12-23).
