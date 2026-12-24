---
name: Keep's own script and style sheet are the most precise reference; live probes have traps
description: Rules, limits and hidden states read from the script Keep's page loads beat guessing from the screen; synthetic events and inner spans mislead
type: project
category: gotcha
date: 2026-12-23
---
Read the rule in the script and the style sheet that keep.google.com serves to the signed-in page, then try it on the page. Save the sources from the test account's browser ([one file per language](gotcha-keep-bundle-strings-per-locale.md)), outside the repository: they are Google's code. Describe the rule in your own words and write your own code.

**What the screen alone got wrong here:** when a tip shows (an hour between two different ones), which notes move to the top, a list's tree rules, the exact cut of a card's text, the size limits, the states of an upload.
**Traps while probing the live page:**
- Drags made with a script's `DataTransfer` are ignored or half handled: an early probe concluded that cards take no dropped file, and they do. Use CDP `Input.dispatchDragEvent`, with real files.
- A script's `.click()` does nothing on the snackbar's buttons; use real mouse events.
- The page requires Trusted Types, so `innerHTML` throws. Keep's own markup can still be put into its live page with `createElement`, which shows states the web version never reaches on its own (a recording's player: Keep's web cannot record).
- Styles read from an inner `span` hide what the parent draws: `#label` links looked as if they had no underline.
- One English string can have several translations; match a translation by its place in the script, not by the English words.
**Evidence:** the rows of `docs/parity/MATRIX.md` observed on 2026-12-22 and 23 name the probes; the rule about dropped files was reported wrong first and corrected with real drags.
