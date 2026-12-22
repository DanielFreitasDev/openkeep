---
name: An empty body merged as "" left a bogus step for Undo
description: The editor's collaborator-merge effect rewrote an empty TipTap body ("<p></p>") with the server's "", adding an undo step; the next render showed Undo enabled on an untouched note
type: project
category: bug
date: 2026-12-19
---
`EditorModal`'s merge effect compares `editor.getHTML()` with `note.bodyHtml` and calls `setContent` when they differ. An empty note reads `<p></p>` in TipTap and `""` on the server, so the effect fired on every open and put a step in TipTap's history. The Undo button is computed at render time, so it read disabled until something re-rendered the editor (the picture viewer opening over it, VIEW-01), then enabled.

**Fix:** the merge skips a server body of `""` when the editor is empty.
**Evidence:** reproduced 2026-12-19 (`editor.can().undo()` true right after opening an empty note); `e2e/tests/viewer.spec.ts` "VIEW-01: the note stays under the veil…" fails without the fix (Undo enabled after the viewer trip). The composer is not affected; Keep itself shows Undo enabled right after "New list" (observed the same day), as OpenKeep does.
**How to apply:** compare emptiness before rewriting editor content from the server; a no-op `setContent` still lands in TipTap's history.
