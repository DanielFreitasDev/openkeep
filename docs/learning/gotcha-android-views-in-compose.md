---
name: Views and Compose in one Android window have their own order of things
description: AndroidViews leave before onDispose, clearFocus hands focus on, editable text scrolls by itself, saved state follows source position, autofill commits
type: project
category: gotcha
date: 2026-12-23
---
- **An `AndroidView` is taken out before `onDispose` runs.** Save what depends on focus at `ON_STOP`.
- **`rememberSaveable` belongs to a place in the source.** After `recreate()` a test only gets its state back if it sets the same lambda object as before. Across a rotation the old and the new composition share the restored `MutableState`.
- **Compose's autofill commits when its fields leave**, also when the device turns, and the password manager then offers to save half a password. Call `AutofillManager.cancel()` at `ON_STOP` while changing configurations.
- **`View.clearFocus()` hands the focus to the first view that takes it** outside of touch mode. A hidden screen needs `FOCUS_BLOCK_DESCENDANTS`.
- **An editable `TextView` scrolls its parents to the caret** before the next frame whenever it is measured. `EditorField.isQuiet` holds that back.
- **`ViewPropertyAnimator` is one object per view.** A listener, duration or interpolator set once stays for the next `animate()`.
- **An `AndroidView` hides the Compose content under it** from screen readers.
- **Compose rounds text to whole pixels** where a `TextView` does not, and the other way round for line heights. Views next to Compose text need `keepType`.
- **`autoLink`** works in `setText`, not while typing.

**How to apply:** look here first when focus, scrolling or restored state surprises. The code that deals with each point has a comment on it.

**Evidence:** each cost a wrong first version of `Editor.kt`, `Login.kt` or `DrawingScreen.kt` in December 2026.
