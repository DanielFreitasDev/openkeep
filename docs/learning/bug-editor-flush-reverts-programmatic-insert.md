---
name: Do not flush the autosave right after a programmatic edit in the editor
description: An immediate flush cleared the dirty flag before the PATCH was pending, and the remote-merge effect wrote the server's older body back over the inserted AI summary
type: project
category: bug
date: 2026-12-19
---
After changing the title or body from code (an AI summary or title applied from a dialog), mark the field dirty and let the autosave debounce save it. Do not call `autosave.flush()` in the same tick.

**Problem/Context:** `EditorModal` merges remote changes into fields that are neither dirty nor focused and have no `patchContent` in flight. `flush()` clears the dirty flag at once, while React Query starts the mutation a few microtasks later. The review dialog closing moves focus off the body, so the merge effect saw a clean, unfocused body that differed from the server and called `setContent(note.bodyHtml)`: the summary vanished without an error.

**Why it matters:** the write looked successful (the insert command returned true) and was silently undone; typing never hits it because the debounce keeps the field dirty and focused.

**How to apply:** for programmatic edits, rely on `markDirty` (TipTap's `onUpdate` does it for the body) and the 500 ms debounce; the editor's close and blur still flush.

**Evidence:** `e2e/tests/ai.spec.ts` "suggest a title and a summary…" failed with the immediate flush (body unchanged after "Add to note") and passes without it (2026-12-19).
