---
name: React Query assumes "online" until the browser fires an event
description: An offline cold start resumed the restored outbox into failing requests and dropped it; main.tsx now seeds onlineManager from navigator.onLine
type: project
category: gotcha
date: 2026-12-19
---
`onlineManager` in React Query 5 starts as online and only changes on `online`/`offline` events; it never reads `navigator.onLine` at startup. `main.tsx` calls `onlineManager.setOnline(navigator.onLine)` before the client is created.

**Problem/Context:** with the outbox restored from IndexedDB (DECISIONS #63), a page that booted offline thought it was online, resumed every queued write, and each one failed its three transport retries. The failures ran `onError`: the offline-created note was removed from the corpus (and so from the local copy) and the queued trash/restore/archive left the outbox for good.
**Why it matters:** it only shows on a reload or a new tab opened while offline, which is exactly the local-first case; online, nothing changes.
**How to apply:** anything that decides "paused or send" at boot must read the real connectivity first. In e2e, the CDP offline emulation does not reach `navigator.onLine` after a reload of a service-worker-controlled page, so the local-first specs pin it with `installOfflineSwitch` (`e2e/tests/local-data.ts`).
**Evidence:** `local-first.spec.ts` "offline: create, edit, archive…" failed (cards missing after the offline reload, "Changes could not be saved.") before the seed and passes after it.
