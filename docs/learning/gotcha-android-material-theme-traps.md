---
name: Material Components themes differ from Keep's in five spots
description: action bar overlay at 60 %, Expressive button paddings leak into dialogs, old alert overlay, lifted app bar color, sheet shape only at first layout
type: project
category: gotcha
date: 2026-12-23
---
Keep's theme derives from Google's private Expressive theme. The public `Theme.Material3Expressive` that OpenKeep builds on differs:

- The dark themes set `actionBarTheme` to an overlay that draws icons at 60 %. Set it to `ThemeOverlay.Material3.ActionBar`.
- `materialButtonStyle` of the Expressive theme leaks its paddings into dialogs that use plain Material 3 buttons.
- `android:alertDialogTheme` still points to the old overlay; platform dialogs look like Android 5.
- `AppBarLayout` keeps the old background after a change of color while it is lifted. Set `isLifted = false` first.
- `BottomSheetBehavior` gives a sheet its shape only at the first layout.
- `recreate()` with edge-to-edge needs `SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN`, or the first frame jumps.
- A `LayoutInflater` keeps its `factory2` when it is cloned: set ours before `super.onCreate`.
- That factory also gets to see the system's own layouts, such as the tip of a button or the bar over a selected text. Those keep the system's font; `Resources.getAttributeSetSourceResId` tells whose layout it is.

**The palette also depends on the system's contrast setting.** An emulator restored from a snapshot can keep the palette of another contrast. Put `contrast_level` to 0.5 and back to 0.0 on both devices before comparing colors.

**How to apply:** compare the resolved attribute (`aapt2 dump`, or `obtainStyledAttributes` in both themes), not the name of the style.

**Evidence:** found one by one against Keep 5.26; `ThemeTest` pins the values that repeat in Kotlin.
