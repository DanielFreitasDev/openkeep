---
name: Views and Compose in one Android window have their own order of things
description: AndroidViews leave before onDispose, clearFocus hands focus on, editable text scrolls by itself, saved and retained state is shared with the window before, autofill commits
type: project
category: gotcha
date: 2026-12-23
updated: 2026-12-25
---
- **An `AndroidView` is taken out before `onDispose` runs.** Save what depends on focus at `ON_STOP`.
- **`rememberSaveable` belongs to a place in the source.** After `recreate()` a test only gets its state back if it sets the same lambda object as before.
- **After a turn of the device the old and the new composition share their state.** `rememberSaveable` puts the `MutableState` itself into the bundle, and nothing copies that unless the process ends; `retain` hands its values on as well. What the old composition clears in `finally` or `onDispose`, or in a coroutine that ends later, is gone for the new one. A message got lost that way, and the board said "Notes you add appear here" during the first download. Ask `currentCoroutineContext().isActive` first.
- **`retain` drops what nobody has claimed soon after the first frame.** Everything on the way to a retained value has to be there in the first composition, so `MainActivity` retains `ready` and the account too.
- **Android forgets the saved state of an app when it is updated**, so no one ever restores the state of an older version.
- **Compose's autofill commits when its fields leave**, also when the device turns, and the password manager then offers to save half a password. Call `AutofillManager.cancel()` at `ON_STOP` while changing configurations.
- **`View.clearFocus()` hands the focus to the first view that takes it** outside of touch mode. A hidden screen needs `FOCUS_BLOCK_DESCENDANTS`. Under Compose that is the topmost one on the screen, not the first in the layout as in Keep. Name the view that is to go on (`BoardPane.leaveField`). In Keep that is why Enter in the search opens the first note that was found: the key goes down in the field and comes up on the card.
- **A window has no focus yet when its views are made again after a turn**, and `showSoftInput` does nothing then. Wait with `View.onWindowFocus`.
- **An editable `TextView` scrolls its parents to the caret** before the next frame whenever it is measured. `EditorField.isQuiet` holds that back.
- **A list on its way to the caret does not know of the keyboard that comes up meanwhile**, and stops with the line under it. `RowList` aims again in `onSizeChanged`. The tests failed only at the size of a tablet.
- **`ViewPropertyAnimator` is one object per view.** A listener, duration or interpolator set once stays for the next `animate()`.
- **An `AndroidView` hides the Compose content under it** from screen readers.
- **Compose rounds text to whole pixels** where a `TextView` does not, and the other way round for line heights. Views next to Compose text need `keepType`.
- **`autoLink`** works in `setText`, not while typing.

**How to apply:** look here first when focus, scrolling or restored state surprises. The code that deals with each point has a comment on it.

**Evidence:** each cost a wrong first version of `Editor.kt`, `Login.kt` or `DrawingScreen.kt` in December 2026.
