---
name: Testing and building Android screens that are read from right to left
description: force_rtl needs a setting, a system property and a framework restart; recycled views forget their direction, popups take START as left, and Keep has absolute margins that must not be mirrored
type: project
category: gotcha
date: 2026-12-25
---
**How to look at both apps that way:** Keep ignores a per-app language it has no words for. What works on an emulator is `adb root`, `settings put global debug.force_rtl 1`, `setprop debug.force_rtl true`, then `stop` and `start`. It takes both: apps read the property, and the framework sets that from the setting whenever it starts. Go back with `0` and `false` the same way; an empty property does not undo it. Set `adb reverse` again afterwards.

**What goes wrong:**

- A view put back with `addViewInLayout(view, index, params, true)` has forgotten its direction, and since its size is known nobody measures it again. It is laid out from left to right. Call `forceLayout()` on it. List items turned around once they had been scrolled out of sight and back.
- The window manager takes `Gravity.START` of a popup for the left. Compute the side yourself.
- In a vertical `LinearLayout` a child with only `layout_gravity="center_vertical"` stays at the left.
- Texts need `textAlignment="viewStart"` to follow the direction of the screen instead of that of their words. `CheckedTextView` has it by default.
- Keep uses `paddingLeft` and `marginLeft` in some styles. Those are not mirrored there, so they must be absolute here as well.
- `autoMirrored` is not for every arrow. Keep leaves undo and redo as they are, and mirrors the way back.
- Look for `-ldrtl` resources in Keep: the back arrow, the motion of the account page, and a factor that mirrors backgrounds.

**Evidence:** both apps compared on a phone and at tablet size, 2026-12-25; `RowListTest`.
