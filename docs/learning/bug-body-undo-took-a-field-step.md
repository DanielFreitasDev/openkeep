---
name: The body's last Ctrl+Z also undid a title edit
description: The editor's onKeyDown runs after ProseMirror's keymap; check defaultPrevented before asking can().undo()
type: project
category: bug
date: 2026-12-19
---
In the note editor, Ctrl+Z typed in the body is ProseMirror's; the dialog's `onKeyDown` (EditorModal) only takes it over once the body's history is empty, handing it to the title/items ring.

**Problem/Context:** ProseMirror's keymap handles the keydown first (on `view.dom`) and the React handler on the dialog runs after it. The handler asked `editor.can().undo()` *after* the undo had happened, so the body's last undo step made it look empty and the same keystroke also undid the latest title edit.
**How to apply:** a handler that runs after ProseMirror must treat `e.defaultPrevented` as "the body took this key" before querying the editor's state.
**Evidence:** `e2e/tests/undo-redo.spec.ts` › "undo goes to the surface it belongs to…" failed with the title reverted to "Plan" before the fix and passes with `if (inBody && e.defaultPrevented) return;` (2026-12-19).
