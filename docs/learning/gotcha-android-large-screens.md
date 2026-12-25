---
name: What is different about Android on a large screen
description: How to make an emulator look like a tablet, which resource qualifiers win, how wide popups get, who reads window animations, and why the first window is gone while a second one opens
type: project
category: gotcha
date: 2026-12-25
---
**An emulator as a tablet:** `wm size 2560x1600` with `wm density 320` is 1280 × 800 dp on its side; swap the two numbers to turn it. Declare the size that way instead of rotating, or the camera cutout ends up at the side. `wm size reset` and `wm density reset` go back. `uiautomator` sees only the active one of two windows next to each other.

**Resources:**

- The smallest width beats the available width, and both beat the orientation: `values-sw1000dp` wins over `values-sw600dp-w840dp`, and `sw600dp` over `land`. Keep's `-land`, `sw600dp`, `sw720dp`, `sw1000dp`, `w840dp` and `h480dp` folders all matter. Some of them also apply to phones on their side.
- apktool prints `@null` for a resource that lives in another split of the app.
- The system reads the animations of a window with the configuration of the whole screen, not of the app's window. Choose them by style in code.

**Sizes:**

- A popup that wraps its content gets no wider than 580 dp from `sw600dp` on (`config_prefDialogWidth`).
- A vertical `LinearLayout` that wraps its width ignores children with `match_parent`; a `ConstraintLayout` or `FrameLayout` counts them. An empty `View` with `match_parent` takes all the width there is, an empty `FrameLayout` takes none.
- `ConstraintLayout` rounds half a pixel up and `LinearLayout` rounds it down.

**Lists:** changing only `spanCount` moves the cards without a motion. They glide after `notifyDataSetChanged()` with stable ids. Cards that are attached again wake the scroll bar.

**Two windows:** `FLAG_ACTIVITY_LAUNCH_ADJACENT` splits the screen, which resizes the first window. Android makes that anew just as the second one opens, and for 50 to 250 ms nobody is there to be asked. This happened in one run of three. A window that comes back has to ask by itself (`NoteWindow.hasLost`), and must not pass for one that was just opened. An app that is stopped half-way through this keeps showing its last picture and looks frozen.

**Evidence:** the two panes, the popups and the screens in a column, compared with Keep at 1280 × 800, 800 × 1280 and 1600 × 1000 dp, 2026-12-25; `WorkspaceTest.aNoteIsOpenInOnlyOneWindow`.
