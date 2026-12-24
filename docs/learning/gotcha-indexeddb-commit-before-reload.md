---
name: An IndexedDB write made right before a reload is lost unless it is committed by hand
description: A transaction left to auto-commit waits for the page to handle its request events; a page that is going away never does
type: project
category: gotcha
date: 2026-12-22
---
Call `tx.commit()` once the requests of a `readwrite` transaction are made (`lib/local-db.ts`).

**Problem/Context:** a click queued a write, the outbox stored it, and the page reloaded at once. The transaction was aborted, because auto-commit only happens after the page has handled the success event of its last request. The write was gone from the outbox though the screen had shown it.
**Why it matters:** it only shows when somebody reloads or closes the tab within milliseconds of an action, which is what a phone does.
**Evidence:** five of eight writes lost in a probe that reloads right after the click, none of twelve with `commit()` (2026-12-22); the list-items test of `local-first.spec.ts` depends on it.
