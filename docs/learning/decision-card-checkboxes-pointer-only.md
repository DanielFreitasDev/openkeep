---
name: A note card's checkboxes are a pointer shortcut, hidden from assistive tech
description: The card is one button; boxes nested in it fail axe's nested-interactive rule, so they tick by pointer and the keyboard ticks items in the open note
type: project
category: decision
date: 2026-12-19
---
A list card's checkboxes are `aria-hidden` spans with a click handler. They are neither checkboxes nor tab stops. Tests find them by `[data-card-box="<item text>"]`.

**Problem/Context:** the card's body is one `role="button"` that opens the note, with Enter, the roving tab stop and j/k. A button's content is presentational: checkboxes nested in it announce nothing, and are still focus stops inside a control. axe reports this as nested-interactive, a serious violation. axe-core 4.12 flags it even with `tabindex="-1"`. Keep avoids it differently: its card is no single control, and its boxes are focusable (`role="checkbox"`, `tabindex="0"`).

**Why it matters:** the accessibility test missed this for months because its board never had a list. Giving it one for the search screen exposed the violation.

**How to apply:**
- Ticking from the card stays a pointer convenience. Keyboard and screen-reader users tick items in the open note, where the checklist rows are real checkboxes.
- Matching Keep's model (focusable boxes in a card that is not a button) would mean rebuilding the grid's focus model. Weigh that before changing it again.
- Recorded as CARD-07, a deviation in `docs/parity/MATRIX.md`.

**Evidence:** fixed on 2026-12-19 in `notes/NoteBody.tsx`. The `a11y.spec.ts` axe run now covers a list card on the board, in light and dark.
