---
name: The snackbar is silent while the editor dialog is open
description: Base UI's modal hides everything outside the dialog from assistive technology, so a snackbar message during editing needs the dialog's own live region too
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-23
---
A message raised while the note editor is open must also go to a live region inside the dialog.

**Problem/Context:** "Grab image text" on a picture without text showed the snackbar ("No text found in the image") correctly, but `getByRole('status')` could not find it: the editor's modal marks the rest of the page hidden from the accessibility tree, and the snackbar lives outside the dialog.

**Why it matters:** a screen-reader user hears nothing, and Playwright role queries fail while the editor is open.

**How to apply:** announce through the editor's `aria-live` region (`announce()` in `EditorModal.tsx`) as well as the snackbar; in e2e, find the snackbar with `page.locator('output')` and the announcement inside the dialog.

**A sentence for a note that is about to open (2026-12-23):** what the drawing editor says on its way out ("Drawing deleted") was announced in the page's live region at the moment the note's dialog took over, and nobody heard it. `announceInNote(text)` in `stores/announcer.ts` leaves the sentence for the note that opens, whose own region says it.

**Evidence:** `ocr.spec.ts` "a picture without text says so…" failed on `getByRole('status')` with the snackbar visible in the screenshot, and passed after the change (2026-12-19).
