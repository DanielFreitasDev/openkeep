---
name: A view that closes on a missing note must wait for the server, not the device's copy
description: With the local-first corpus, /?note=<id> for a note made on another device closed the editor at once, because "not in the loaded list" was read before the server answered
type: project
category: bug
date: 2026-12-19
---
The editor (and the photo viewer) close themselves when their note is not in the corpus, which is how a link to a nonexistent or foreign note falls back to the board, as in Keep. With local-first editing (DECISIONS #63), the corpus is the device's own copy until the first fetch returns: `local-persist.ts` puts it in place with `updatedAt: 0`, and React Query reports it as `isSuccess` right away.

**Problem/Context:**
- A link to a note made since the device's last visit, on another device or through the API, pointed past that copy.
- `EditorModal` read "not in the list" as "does not exist" and closed before the server's answer arrived, so the link landed on the board.
- The first visit on a device worked, because there was no copy yet. That is why only the second half of `ai.spec.ts` "an unlabelled note gets label chips…" failed, and the failure looked like flakiness.

**Fix:** the notes query records when the server has answered (`corpusConfirmedByServer()` in `lib/notes-api.ts`). `useNotesCorpus()` (`hooks/use-notes-corpus.ts`) exposes `settled`, which is true once the server has answered, or when there is no network to ask (`fetchStatus` paused), or when the fetch failed. The editor and the photo viewer close only once `settled` is true.

**How to apply:**
- Any new view that reacts to a note being absent from the corpus must use `settled`, not `isSuccess`.
- `dataUpdatedAt > 0` is not a substitute: optimistic writes and realtime events also set data before the first fetch returns.

**Evidence:** `e2e/tests/local-first.spec.ts` › "a link to a note made on another device opens, though the local copy predates it". On 2026-12-19 it passed with the fix and failed with the old rule restored in the hook (`toHaveValue('Made elsewhere')`: element not found). The trace of the original `ai.spec.ts` failure showed no request for the note at all after `page.goto('/?note=<id>')`, and the board in the page snapshot.
