---
name: The body's last Ctrl+Z also undid a title edit
description: The dialog's onKeyDown runs after ProseMirror's keymap, and defaultPrevented does not say who undid; decide who takes Ctrl+Z in the capture phase
type: project
category: bug
date: 2026-12-19
updated: 2026-12-22
---
Decide who takes Ctrl+Z before ProseMirror sees the key: `onKeyDownCapture` on the dialog leaves it to the body only while `editor.can().undo()` is true, and gives it to the title and items history otherwise.

**Problem/Context:** ProseMirror's keymap handles the keydown first (on `view.dom`) and the React handler on the dialog runs after it. The handler asked `editor.can().undo()` *after* the undo had happened, so the body's last undo step made it look empty and the same keystroke also undid the latest title edit.
**Correction (2026-12-22):** the first fix, `if (inBody && e.defaultPrevented) return;`, was wrong. ProseMirror calls `preventDefault` on Ctrl+Z, Y, B and I even when its history is empty, so once the body had nothing left to undo the keys did nothing at all. Only the state *before* the key says who should act.
**How to apply:** a handler that must know whether ProseMirror will act asks in the capture phase, before it does.
**Evidence:** `e2e/tests/undo-redo.spec.ts` › "undo goes to the surface it belongs to…" failed with the title reverted to "Plan" before the first fix; `e2e/tests/conversions.spec.ts` "Ctrl+Z takes a conversion back between the steps around it, and Ctrl+Y does it again" walks from one history into the other and back (2026-12-22).
