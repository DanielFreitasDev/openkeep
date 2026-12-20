---
name: A hover shadow cast by the card's own opaque box darkens its rounded corners
description: Chrome blends an outer box-shadow into the antialiased corner of a rounded box differently when the box that casts it is opaque or the shadow is painted after the edge; Keep casts the card's from a transparent box under it
type: project
category: gotcha
date: 2026-12-19
---
Keep's hover shadow on a note card belongs to a transparent, borderless box of the card's size, painted under the card's paper and edge. Cast it the same way (the grid's wrapper around the card, `cardShadowClass`), or the card's rounded corners read darker than Keep's.

**Problem/Context:** pixel diff of the hovered "Feira de sábado" card, Chrome 159, DPR 1. With the shadow on a separate layer painted over the card, or on the card's own opaque box, the corner pixels of the 8px radius came out 5 to 15 levels darker than Keep's: about 45 pixels per card. At rest the corners matched, so the edge itself was right.
**Why it matters:** the difference looks like a radius or border-colour bug and invites fixes there. Order matters at a partially covered pixel: Keep composites the edge over the shadow; a shadow layer on top composites the shadow over the edge. And for an opaque box Chrome draws the outer shadow under the whole box instead of clipping it to the outside, so it shows through the edge's antialiased rim.
**How to apply:** cast an element's shadow from a transparent box with the same radius that paints before the bordered, opaque element (a parent, or a wrapper). Moving the shadow from a layer above the card to the wrapper took the hovered card from 85 to 46 differing pixels of 44,880, the rest being the body text's font antialiasing. The same mechanism likely explains the composer's and editor's corner residue recorded in PARITY.md.
**Evidence:** side-by-side measurement on 2026-12-19; `e2e/tests/touch-cards.spec.ts` (the wrapper carries the shadow, the card none, and it is full on the first read after the hover).
