---
name: Playwright role locators still see an inert subtree
description: With the note editor kept under the photo viewer as `inert`, page-level getByRole matched both dialogs; aria-hidden on the covered popup fixes the tests and says the same to assistive tech
type: project
category: gotcha
date: 2026-12-19
---
VIEW-01 keeps the note editor painted under the viewer's veil, `inert`. Chrome drops an inert subtree from the accessibility tree, but Playwright's `getByRole` does not treat `inert` as hidden: `page.getByRole('dialog')` and `getByRole('button', { name: 'Edit drawing' })` resolved to the viewer's element and the inert editor's (strict-mode violations in `media.spec.ts` and `viewer.spec.ts`).

**Fix:** the covered popup also gets `aria-hidden` (redundant with `inert` for browsers, read by Playwright). Nothing inside can hold focus, so `aria-hidden` cannot hide a focused element.
**Related trap:** the viewer hands the focus back to the picture that opened it from an effect cleanup. React's development double mount runs that cleanup once at mount, so a cleanup that also cleared the remembered opener left nothing for the real close; read it there, clear it only when a new viewer opens.
**Evidence:** `e2e/tests/viewer.spec.ts`, `e2e/tests/media.spec.ts` (2026-12-19); `components/notes/EditorModal.tsx` (`covered`), `components/notes/PhotoViewer.tsx` (`rememberViewerOpener`).
**How to apply:** when a surface stays mounted under another, pair `inert` with `aria-hidden`, or scope locators to the top surface.
