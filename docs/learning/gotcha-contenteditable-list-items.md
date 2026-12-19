---
name: Checklist items are contenteditable fields, not textareas
description: Rich list items (COMP-02) made each item a single-block contenteditable; tests read text, Enter arrives as beforeinput, and the DOM is written only when it disagrees with the item
type: project
category: gotcha
date: 2026-12-19
---
Each checklist item — in the editor and in the composer — is a `RichItemField`: a `div[role=textbox][contenteditable]` holding inline content only, with the block (Heading 1, Heading 2, Normal) drawn on the field through `data-block`.

**Problem/Context:** formatting inside items (Keep parity, DECISIONS #71) cannot live in a textarea. A TipTap editor per row was too heavy for a 1,000-item list, so the field is a plain contenteditable whose content is read back as text runs (`lib/item-dom.ts`) and rebuilt canonically (`@openkeep/shared` `item-html.ts`).
**Why it matters:** several things a textarea did for free change:
- Playwright: `toHaveValue` throws on these fields — assert with `toHaveText`; `fill`, `press` and `Shift+Home` still work. Read values with `textContent`, not `.value`.
- Enter and Shift+Enter arrive as `beforeinput` (`insertParagraph`/`insertLineBreak`) and are turned into a split there; a keydown handler for Enter would split twice. Enter over a selection takes the selection out first, as ProseMirror does — splitting at its start instead moved the whole item into the new row (`rich-list.spec.ts` caught it after a format command left the text selected).
- The browser's own `format*` and `history*` input types are blocked; Ctrl+B/I/U, Ctrl+Alt+0/1/2 and Ctrl+\ are handled on keydown. A mark on a bare caret is the one place `execCommand` is used (typing style).
- The DOM is written only when the runs it holds differ from the item (a remote edit, an undo, a format command); otherwise React would reset the caret on every keystroke.
- `white-space: pre-wrap` keeps the browser from writing NBSPs; the reader still maps NBSP to a space.
**How to apply:** new code that focuses or measures an item uses `setItemSelection`/`itemSelection` (plain-text offsets), never `selectionStart`; a new e2e assertion on an item uses `toHaveText`; the initial-focus selector is `[role="textbox"][aria-label="List item"][contenteditable="true"]`.
**Evidence:** `e2e/tests/checklists.spec.ts` (13/13) and `undo-redo.spec.ts` pass after switching their item assertions from `toHaveValue` to `toHaveText` (2026-12-19); `e2e/tests/rich-list.spec.ts`.
