---
name: Editor popovers must hand the caret back synchronously
description: Closing a TipTap popover leaves focus on <body> for a frame and swallows the next keystrokes; refocus synchronously, only on cancel reasons
type: project
category: gotcha
date: 2026-12-18
---
When an editor popover (the `[[` note-link or `#` label picker) closes, give focus back to the editor synchronously, and only for cancel reasons (`escape-key`, `close-watcher`).

**Problem/Context:** when the popup unmounts, focus lands on `<body>` and the editor regains it a frame later; whatever was typed in that window is discarded. Deferring the insert cannot win the race, because TipTap's chained `.focus()` is itself deferred to a `requestAnimationFrame`. It was invisible on an idle machine, lost a sentence on a busy one, and made `note-links.spec.ts` flaky in full runs.
**Why it matters:** every new popover, menu or picker inside the editor hits the same trap.
**How to apply:** take focus synchronously, so the popup's `focusout` names the editor as its `relatedTarget`. Do not refocus on `outside-press` or `focus-out`: the user reached for something else on purpose. In tests, type right after the action or record focus events; asserting focus after a wait hides the bug.
**Evidence:** commits 71a3f35 and 8515ed5 (2026-08-03). `returnCaretOnCancel` and `insertNoteLink` in `apps/web/src/lib/tiptap.ts`.
