---
name: A list's body may be a blank `<p></p>`; only text makes a mixed note
description: An old editor bug saved "<p></p>" over list bodies, so "is this list a mixed note" must test for text (isMixedNote), not for a non-empty string
type: project
category: gotcha
date: 2026-12-19
---
Use `isMixedNote(note)` / `isBlankBody(html)` from `@openkeep/shared` whenever a list's body decides anything — card, editor, print, public page, MCP rendering, conversions.

**Problem/Context:** R13 defines a mixed note as a list whose body has text (DECISIONS #72). Before the fix recorded in `bug-hidden-editor-wrote-list-body.md`, the editor's hidden TipTap instance saved `<p></p>` over list bodies, and those rows are still in databases. Testing `bodyHtml !== ''` would turn every such list into a "mixed" note with an empty text field above its items, and "Hide checkboxes" would open the converted text with an empty paragraph.
**Why it matters:** a visible regression on old data that no fresh test database reproduces.
**How to apply:** server code that reads a list's body checks `bodyText` (derived plain text) rather than `bodyHtml`; client code calls `isMixedNote`. The editor keeps the text field open for the session once shown, so emptying the text while typing does not unmount it.
**Evidence:** `bug-hidden-editor-wrote-list-body.md` (the `"<p></p>"` PATCH); `isMixedNote` in `packages/shared/src/lib/item-html.ts`; the conversion in `apps/server/src/modules/notes/service.ts` (`convertNote`, `own`).
