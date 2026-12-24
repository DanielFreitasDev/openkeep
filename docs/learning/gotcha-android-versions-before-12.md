---
name: What looks right on Android 15 breaks on Android 8 to 12
description: color selectors as backgrounds crash before 10, plain window colors get lost up to 9, shadow colors start at 9, insets listeners on the decor view remove the bars' colors, sheets get white buttons up to 12
type: project
category: gotcha
date: 2026-12-24
---
Keep itself needs Android 12L, so nothing below that can be compared. OpenKeep runs from Android 8.0 on.

- **Before Android 10 a color state list is no drawable.** `android:background="@color/x"` closes the app if `x` is a selector. Use a `<shape>` with that color. `LayoutsTest` opens every layout and drawable.
- **Up to Android 9 a window ignores a background that is a plain color behind an attribute.** Material's `windowBackground` is `?android:attr/colorBackground`; with `#FFFFFF` there the window stays black and shows what was drawn before. Name a color resource. `theSetupHidesWhatIsUnderIt` in `WidgetTest` holds it.
- **Shadow colors exist from Android 9 on.** Material hides the shadow of its app bar and search bar with a transparent one, so older versions show a dark line. `android:outlineProvider="none"` casts no shadow on any version.
- **A listener for insets on a window's decor view** takes the place of the one that paints behind the status and navigation bars.
- **Up to Android 12 the buttons of a window that dims are always white**, whatever `windowLightNavigationBar` says. Sheets need a dark bar there; `values-v29` and `values-v32` tell the versions apart.
- **`Resources.getAttributeSetSourceResId`** needs Android 10, `SQLiteOpenHelper` is `AutoCloseable` from 10, `ClipboardManager` needs a thread with a looper on 8.

**`enableEdgeToEdge()` with its defaults** draws a band behind three-button navigation on every version, and follows the device's night mode rather than the app's theme. Pass a `SystemBarStyle` of the app's own.

**How to apply:** run the whole instrumented suite on API 26 before a release that changes layouts or themes, and look at the main screens there. Compare with Keep also with three buttons, not only with gestures.

**Evidence:** opening the drawing editor closed the app on Android 8, found on 2026-12-24 before it was published.
