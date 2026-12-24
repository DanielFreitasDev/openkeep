---
name: Base UI dialogs over dialogs: no veil, no click outside, focus that lingers
description: A nested Dialog draws no backdrop without forceRender, an AlertDialog never closes on an outside press, and a closing popup keeps the focus for a moment
type: project
category: gotcha
date: 2026-12-23
---
A question over an open note goes through `components/notes/ConfirmDialog.tsx`, which already deals with these:

- **`Dialog.Backdrop` and `AlertDialog.Backdrop` are not rendered for a nested dialog** unless they have `forceRender`. Questions, version history and Collaborators opened over a note had no dark veil.
- **An `AlertDialog` ignores presses outside on purpose.** Keep's questions close on them: put an `onClick` on the backdrop. The parent ignores that press, since its target is not its own backdrop.
- **A nested question must be inside the parent dialog's React tree**, or the parent closes when the focus moves to it.
- **A popup that is closing stays in the page and keeps the focus for a moment**, marked `data-closed`. The shortcut engine skips keys pressed inside an open popup, so its selector excludes those (`POPUPS` in `lib/keyboard.ts`).
- **`finalFocus` may be called more than once** for one closing; a function there must be repeatable.
- On Escape the dialog's document listener closes it and stops the event; a field inside that wants Escape for itself stops the propagation in its own React `onKeyDown`. So must a handler that *opens* a question on Escape, or the question takes that same Escape and closes at once.
- **The focus to give back is noted late**, in the focus manager's second commit. A child that focuses itself in an effect as the dialog opens is noted instead of the button outside, and closing leaves the focus on `<body>`. Give it through `initialFocus`.
**Evidence:** `ConfirmDialog.test.tsx`, `DeleteNotesDialog.test.tsx`, `lib/keyboard.test.ts`; Base UI 1.6.0 source (2026-12-23).
