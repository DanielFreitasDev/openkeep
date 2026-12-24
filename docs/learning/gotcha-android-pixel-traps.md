---
name: Where a pixel goes when an Android layout is right and the picture is not
description: translucent tints let the drawable shine through, vectors blur at fractions, includes drop margins, weights round differently, cards take the tint of their window
type: project
category: gotcha
date: 2026-12-24
---
Found while comparing whole screens with Keep:

- `android:tint` on the platform's `ImageView` works in `SRC_ATOP`. A translucent tint lets the drawable's own white show. Put the color into the drawable.
- A `VectorDrawable` that lands on half a pixel is blurred. Make it as large as the view and place the path inside.
- An `<include>` with its own `layout_width` and `layout_height` drops the margins of the layout it includes.
- The styles of `MaterialButton` set `paddingStart` and `paddingEnd`, which win over `android:paddingHorizontal`.
- In a row with weights the odd pixel goes to the first child if they are `match_parent` wide, and to the last if they are `0dp`.
- The color of a `MaterialCardView` is tinted by the elevation of its window (`android:windowElevation`).
- A letter that stands for a picture needs its size in dp, or it grows out of the disc at a large font scale.

**On the device:** `adb shell monkey` gives the rotation back to the sensor when it ends, so start apps with `am start -n`. `UiObject2.swipe(direction, percent)` needs a speed on small views, or they only get a press and a release.

**Evidence:** the account page and the widgets, 2026-12-24.
