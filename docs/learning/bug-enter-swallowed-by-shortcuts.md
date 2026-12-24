---
name: Shortcuts on Enter must leave focused controls alone
description: The capture-phase shortcut manager claimed the grid's bare Enter everywhere, so focused links and buttons stopped responding to Enter
type: project
category: bug
date: 2026-12-18
updated: 2026-12-22
---
A shortcut bound to Enter or Space never claims a focused link, button, checkbox or menu item: `KeyboardManager.handle` returns early for `isActivatableTarget` (`apps/web/src/lib/keyboard.ts`).

**Problem/Context:** the grid binds a bare `enter` (open the note picked with j/k). The manager listens in the capture phase and calls `preventDefault()` on every matching combo outside text fields, so the browser never synthesized the click: sidebar links, Settings, Sort, card menus and checklist checkboxes ignored Enter (Space still worked on buttons, and links have no Space activation at all). A keyboard user could not navigate between views.
**Why it matters:** WCAG 2.1.1 (keyboard) failure on every screen, invisible to mouse users and to tests that click.
**How to apply:** when adding a binding for a key with native activation semantics, rely on this exception instead of special-casing targets in the handler. The note card (`div[role=button]`) handles Enter in its own `onKeyDown`, which runs after the capture-phase manager has stepped aside.
**The same reach, in menus (2026-12-22):** listening in the capture phase, the engine also hears what is pressed inside an open menu or dialog. Escape in a card's menu cleared the selection behind it. A key pressed inside an open popup now reaches only the editor's and the dialogs' scopes (`POPUPS` in `lib/keyboard.ts`); one that is closing (`data-closed`) no longer counts, or the first key after it would be lost.
**Evidence:** found by the runtime audit of 2026-12-18 in Chromium and Firefox; unit test in `apps/web/src/lib/keyboard.test.ts` ("leaves Enter and Space to the focused link, button or checkbox") and e2e `e2e/tests/keyboard-activation.spec.ts`; verified on a production build in Chromium and WebKit (Enter on "Archive" navigates, Enter on "Settings" opens the menu).
