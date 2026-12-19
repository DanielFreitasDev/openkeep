---
name: Reversed — a note card's checkboxes as a pointer shortcut hidden from assistive tech
description: Kept for its history. The card was one button, so its boxes were aria-hidden spans; reversed on 2026-12-19 for Keep's measured model (see decision-card-open-control-siblings.md)
type: project
category: failed
date: 2026-12-19
updated: 2026-12-19
---
**Reversed on 2026-12-19.** The current decision is [the card's open control and its sibling controls](decision-card-open-control-siblings.md).

**What it was:** the card's body was one `role="button"` that opened the note, so its list boxes were `aria-hidden` spans with a click handler, neither checkboxes nor tab stops (found by `[data-card-box]`). It avoided axe's nested-interactive rule (serious; axe-core 4.12 flags it even with `tabindex="-1"`), and keyboard and screen-reader users had to tick items in the open note.

**Why it was reversed:** it was a deviation from Keep (MATRIX CARD-07). Measured on keep.google.com, Keep's card is a focusable container with no role, and its boxes are `role="checkbox"` tab stops: card, select, pin, open boxes, "+N completed" toggle, ticked boxes, toolbar; Space ticks in place. The note above already warned that matching it meant rebuilding the card's focus model; that rebuild is what replaced it.

**Still true:** the accessibility test missed the original violation for months because its board never had a list; keep a list card in `a11y.spec.ts`.

**Evidence:** introduced and reversed on 2026-12-19 (`notes/NoteBody.tsx`, `notes/NoteCard.tsx`); DECISIONS #59.
