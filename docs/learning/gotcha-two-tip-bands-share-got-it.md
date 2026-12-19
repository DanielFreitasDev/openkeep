---
name: Two tip bands can share one editor, each with "Got it"
description: The pin band atop a text note and the undo band under the bar show together; a test that clicks the dialog's "Got it" by name hits two buttons
type: project
category: gotcha
date: 2026-12-19
---
Keep's one-time pin band ("Pin your important notes to the top.") shows atop an open text note of an account with no pinned note, and "Grab image text" raises the undo band under the bar. On a fresh test account both are up at once, and both buttons are named "Got it", as on Keep.

**Causes of the ocr.spec failures the pin tip exposed** (reproduced 2026-12-19 with the spec's "dismiss the pin tip" workaround removed):
1. `getByRole('dialog').getByRole('button', { name: 'Got it' })` resolved to both bands' buttons (Playwright strict-mode violation).
2. In a full run (not in isolation: 6 of 6 passed alone) the first test closed the note — the failure snapshot shows the board with no editor. The test explains it: its `openMore` clicked More and returned without waiting, `toHaveCount(0)` on a menu item passed against a menu that had not opened yet, and the following Escape — meant for the menu — closed the editor, so "Add image" was gone. The pin band's extra render makes the menu later, so it loses that race more often; the app behaves as Keep does, the test asserted too early.
**How to apply:** scope a tip's "Got it" to its own band (`tipText.locator('..')`), never to the dialog; wait for a menu to be visible before asserting what it lacks, and for it to be gone before the next Escape. Each band's button is described by its own text (`aria-describedby`), so assistive tech can tell them apart too.
**Evidence:** `e2e/tests/ocr.spec.ts` "grabs the text to the end of the note…"; `components/notes/TipBand.tsx`, `components/notes/PinTip.tsx`.
