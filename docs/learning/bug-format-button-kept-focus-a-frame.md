---
name: What was typed right after a formatting button was lost
description: TipTap's chained focus() waits for a frame, so the pressed button keeps the focus and the next keys go to it; use chainFromCaret
type: project
category: bug
date: 2026-12-22
---
Start a command from a toolbar with `chainFromCaret(editor)` (`apps/web/src/lib/tiptap.ts`), never with `editor.chain().focus()`.

**Problem/Context:** TipTap defers `view.focus()` to a `requestAnimationFrame`. Until that frame the button that was pressed has the focus: letters typed at once are lost, and a space presses the button again and undoes the format. On an idle machine the frame comes first, so it showed only as `markdown.spec.ts` failing now and then (7 of 11 runs on `main`); a fast typist could lose the first letter the same way.
**Why it matters:** retries hid it for weeks, and it looks like a slow test rather than a product bug. A new button in the bar, or a new toolbar, falls into it again.
**How to apply:** `chainFromCaret` takes the focus synchronously and then runs the chain. The bar's buttons also prevent the default of `mousedown`, so the caret never leaves the text. To test this kind of race, slow the page's own `requestAnimationFrame` down instead of repeating the test.
**Evidence:** `e2e/tests/markdown.spec.ts` › "what is typed straight after a formatting button lands in the note" delays frames by 1.5 s: it fails with the old chain and passed 3 of 3 with the fix, and the whole file passed 5 times in a row (60 of 60) with retries off. The same trap for popovers: `gotcha-editor-popover-focus-handoff.md`.
