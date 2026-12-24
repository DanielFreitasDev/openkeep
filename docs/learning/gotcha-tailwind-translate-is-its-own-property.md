---
name: Tailwind 4 moves things with `translate`, not `transform`
description: transition-transform or transition-[transform] does not animate a -translate-y-* class; transition the translate property
type: project
category: gotcha
date: 2026-12-22
---
`-translate-y-5` sets the CSS `translate` property in Tailwind 4 (`rotate` and `scale` have theirs too), so a transition written for `transform` jumps instead of sliding. Use `transition-[opacity,translate]`; `transition-transform` covers the four properties, `transition-[transform]` only one.

**Also in Tailwind 4:** of two conflicting utilities on one element the stylesheet's order wins, not the order in the class list. To recolour something inside a component, set the CSS variable it reads (`[--k-glyph:#fff]`), or mark the utility with `!`.
**Evidence:** the computed style of `-translate-y-5` is `translate: 0px -20px` with `transform: none`; the selection bar and the snackbars animate that property (`SelectionBar.tsx`, `SnackbarHost.tsx`), 2026-12-22.
