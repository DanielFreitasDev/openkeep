---
name: React Query mutations: callbacks that vanish, awaits that never end, retries that lose their place
description: Per-call callbacks die with the component, mutateAsync waits forever offline, isPending lags a render, a retry goes to the back of our queue, and a hidden page resumes nothing
type: project
category: gotcha
date: 2026-12-23
---
Six behaviours of mutations (v5) that each caused a bug here:

- **Callbacks given to `mutate(vars, { onSuccess })` do not run once the component that called it has unmounted**, and only the latest call's run. A message that must come anyway hangs on `mutateAsync(vars).then(…, () => undefined)` or on the options of the hook.
- **`mutateAsync` awaited without a connection never settles**: the mutation is paused, not failed. Do not put an `await` on it between a click and what the person sees. A query is only paused too: neither loading nor in error, so a dialog shows nothing.
- **`isPending` is as new as the last render.** Right after `mutate()` ask the mutation cache (`queuedWrites`, `contentUnderWay`); the mutation is `pending` there at once, while `onMutate` runs a microtask later.
- **A retry by React Query is a new turn.** With writes chained per note, a create that got lost was sent again after the text of the same item, which had already got a 404. Lost requests are resent inside the lane (`delivered` in `lib/note-queue.ts`).
- **A paused mutation goes on only on a page that is visible.** The connection back, a tab behind another kept what was written in it until somebody looked at it, and nothing said so. `watchConnection` (`lib/connection.ts`) resumes those of a hidden page.
- **`queryClient.resumePausedMutations()` does nothing offline**, and a restored mutation that was never started runs at once when the connection returns, ahead of those that were paused in this page. `getMutationCache().resumePausedMutations()` gives it a place among them (`lib/local-persist.ts`).
**In unit tests:** a write left paused by one test is sent during the next one, and one that is never answered blocks its note's lane: use another note id per test.
**Evidence:** `lib/connection.test.ts`, `lib/local-persist.test.ts`, `lib/note-queue.ts`, `hooks/use-note-mutations.ts` (`mergeWithToast`), `lib/note-mutation-defaults.test.ts`, `conversions.spec.ts` (2026-12-22 and 23).
