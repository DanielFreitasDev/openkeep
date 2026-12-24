---
name: React Query mutations: callbacks that vanish, awaits that never end, retries that lose their place
description: Per-call callbacks die with the component, mutateAsync waits forever offline, isPending lags a render, and a retry goes to the back of our queue
type: project
category: gotcha
date: 2026-12-23
---
Four behaviours of `useMutation` (v5) that each caused a bug here:

- **Callbacks given to `mutate(vars, { onSuccess })` do not run once the component that called it has unmounted**, and only the latest call's run. A message that must come anyway hangs on `mutateAsync(vars).then(…, () => undefined)` or on the options of the hook.
- **`mutateAsync` awaited without a connection never settles**: the mutation is paused, not failed. Do not put an `await` on it between a click and what the person sees. A query is only paused too: neither loading nor in error, so a dialog shows nothing.
- **`isPending` is as new as the last render.** Right after `mutate()` ask the mutation cache (`queuedWrites`, `contentUnderWay`); the mutation is `pending` there at once, while `onMutate` runs a microtask later.
- **A retry by React Query is a new turn.** With writes chained per note, a create that got lost was sent again after the text of the same item, which had already got a 404. Lost requests are resent inside the lane (`delivered` in `lib/note-queue.ts`).
**In unit tests:** a write left paused by one test is sent during the next one, and one that is never answered blocks its note's lane: use another note id per test.
**Evidence:** `lib/note-queue.ts`, `hooks/use-note-mutations.ts` (`mergeWithToast`), `lib/note-mutation-defaults.test.ts`, `conversions.spec.ts` (2026-12-22 and 23).
