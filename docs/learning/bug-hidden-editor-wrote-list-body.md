---
name: The editor's hidden body must not write while the note is a list
description: TipTap stays alive behind a checklist; its update events saved "<p></p>" over the body until onUpdate ignored lists
type: project
category: bug
date: 2026-12-18
---
`EditorModal`'s TipTap `onUpdate` returns early while the note is a list, and `setEditable(canEdit, false)` emits no update.

**Problem/Context:** the editor creates its TipTap instance for every note, lists included, and only swaps the checklist in front of it. TipTap emits `update` for things that change no text — `setEditable` does by default — and `onUpdate` marked the body dirty with the empty document's HTML. Opening a note that had just become a list (card menu "Show checkboxes") then PATCHed `{"bodyHtml":"<p></p>"}` twice; converting back from the editor showed an empty body. It surfaced when the editor started focusing the first list item on open (Keep's behavior) instead of the title, which changed the event timing.
**Why it matters:** silent data loss on an ordinary flow, invisible until the note is converted back to text.
**How to apply:** a surface that is not the note's source of truth (the TipTap body of a list, the items of a text note) must never mark fields dirty; check the note type in the callback through a ref, since TipTap callbacks outlive the render that created them. Pass `false` as `emitUpdate` when toggling editability or setting content that changes nothing.
**Evidence:** `e2e/tests/checklists.spec.ts` "convert text ↔ list from the card menu" failed with the empty-body PATCH captured in its trace (2026-12-18); `isListRef` and `onUpdate` in `apps/web/src/components/notes/EditorModal.tsx`.
