---
name: Ctrl+Shift+8 pressed twice raced the server's answer
description: The note↔list toggle read the stale `isList` before the conversion came back, so a second quick press converted to a list again; it also announced each flip twice
type: project
category: bug
date: 2026-12-19
---
`m.convert` is not optimistic: `isList` flips only when the server answers. The keydown handler chose its direction from `isList` and announced "Checkboxes shown" at once, so a second press before the answer sent "to list" again and the note stayed a list (A11Y-05 failed on main too); the `isList` effect announced the flip a second time.

**Fix:** a pending-target ref. A press while a conversion is pending only flips the target; the `isList` effect sends the next conversion when the first answer lands and clears the ref once `isList` matches. Announcements come only from the flip itself. Requests never race, and two quick presses end where they started.
**Evidence:** `e2e/tests/a11y.spec.ts` "two quick Ctrl+Shift+8 presses…" (the convert route delayed 700 ms) fails on the old handler; A11Y-05 passes with `--retries=0`.
**How to apply:** a keyboard toggle whose state comes back from the server must aim at its pending target, not at the last rendered state.
