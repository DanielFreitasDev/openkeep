---
name: A note card is a stretched open control with sibling controls painted over it
description: No control inside another; the content lets the pointer through to the open control, and every control is raised over it with pointer-events back on
type: project
category: decision
date: 2026-12-19
updated: 2026-12-19
---
The card's open action is a childless `div[role="button"][data-card-open]` named by the title, absolutely positioned over the card's whole border box and first in the DOM. Select, pin, item checkboxes, the completed toggle, chips and toolbar are its siblings. DECISIONS #59 has the why.

**Problem/Context:** a card that is one button cannot hold checkboxes (axe nested-interactive); Keep's tab order and Space-to-tick need them to be real controls.

**Why it matters (the traps found doing it):**
- Painting decides hit-testing. The open control is positioned, so it covers the static text (a click there opens the note), but any later *positioned* box or any element with `opacity < 1` (a stacking context) paints over it and swallows the click. So the content wrappers carry `pointer-events: none` and each control takes it back with `pointer-events: auto` (plus `relative` where it has to paint over). A ticked row's fade sits on the box and the words, never on the row.
- A `<button>` as the open control would stop Firefox from starting the card's drag (it never drags from a form control); it is a `div` with Enter/Space handled.
- Playwright clicks the center of a locator and fails if another element is on top there. A card's center can be its completed toggle, a file chip or a reminder chip, so open such cards with the `openNoteCard` helper (it clicks the title); chips and the toolbar row let the pointer through between their buttons.
- `cardByTitle` is the open control: it has no text. Read a card's content through `cardRootByTitle`.

**How to apply:** a new control on the card goes inside one of the pointer-transparent wrappers with `pointer-events-auto`, never inside the open control. Run axe on a board with a list card.

**Evidence:** `notes/NoteCard.tsx`, `notes/NoteBody.tsx`; `checklists.spec.ts` (Keep's tab order, Space/Enter), `keyboard-activation.spec.ts` (focus back to the card), `a11y.spec.ts`.
