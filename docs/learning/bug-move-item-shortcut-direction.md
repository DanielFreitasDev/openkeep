---
name: Ctrl+Shift+O moves a list item down, Ctrl+Shift+P up
description: OpenKeep had the item-move shortcut reversed; Keep's help reads "next/previous" for o/p and Keep moved the item down on Ctrl+Shift+O
type: project
category: bug
date: 2026-12-19
---
In a list item, `Ctrl+Shift+O` moves the item to the next position (down) and `Ctrl+Shift+P` to the previous one, matching `Ctrl+O`/`Ctrl+P` (next/previous item).

**Problem/Context:** OpenKeep moved the item up on `Ctrl+Shift+O`. Keep's shortcuts dialog lists "Move list item to next/previous position — Ctrl + Shift + o / p", and the COMP-02 probe saw Keep move the item down one position on `Ctrl+Shift+O`.
**Why it matters:** a Keep user's muscle memory moved items the wrong way.
**How to apply:** o is always "next", p "previous", with or without Shift. The OpenKeep extras `Shift+N`/`Shift+P` (non-typing selection) are a different binding and unchanged.
**Evidence:** the COMP-02 capture of keep.google.com (`SPEC-comp02-2026-12-19.md`, step 5); `e2e/tests/keep-keys.spec.ts` "Ctrl+O / Ctrl+P walk a list…" fails before the fix in `ChecklistEditor.tsx` and passes after; `rich-list.spec.ts` step 5.
