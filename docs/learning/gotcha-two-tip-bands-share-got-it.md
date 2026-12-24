---
name: Bands at the top of a note: one tip at a time, and the "Sent" band beside it
description: Keep shows one tip at a time and a different one only an hour later, so a test that waits for a tip must have dismissed the others; scope its "Got it" to its own band
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-22
---
Keep's script allows one tip band in the page. While one is up no other shows; once it has gone, the same one may come back at once and a different one only after an hour, counted from when it left (closing the note counts). OpenKeep does the same (`hooks/use-tip.ts`, `components/notes/TipBand.tsx`).

**For tests:** `signUpFreshUser` dismisses every tip. A test of one tip gives it `tips: ['<id>']` alone, or moves the clock an hour on (`page.clock.fastForward('01:00:01')`). The band "Sent Today, …" of a reminder is no tip and can be up together with one.

**Before 2026-12-22** two bands could be up at once here, both with a button named "Got it".

**Causes of the ocr.spec failures the pin tip exposed** (reproduced 2026-12-19 with the spec's "dismiss the pin tip" workaround removed):
1. `getByRole('dialog').getByRole('button', { name: 'Got it' })` resolved to both bands' buttons (Playwright strict-mode violation).
2. In a full run (not in isolation: 6 of 6 passed alone) the first test closed the note — the failure snapshot shows the board with no editor. The test explains it: its `openMore` clicked More and returned without waiting, `toHaveCount(0)` on a menu item passed against a menu that had not opened yet, and the following Escape — meant for the menu — closed the editor, so "Add image" was gone. The pin band's extra render makes the menu later, so it loses that race more often; the app behaves as Keep does, the test asserted too early.
**How to apply:** scope a tip's "Got it" to its own band (`tipText.locator('..')`), never to the dialog; wait for a menu to be visible before asserting what it lacks, and for it to be gone before the next Escape. Each band's button is described by its own text (`aria-describedby`), so assistive tech can tell them apart too.
**Evidence:** `e2e/tests/ocr.spec.ts` "grabs the text to the end of the note…"; `e2e/tests/tips.spec.ts`; `components/notes/TipBand.tsx`.
