---
name: What a widget's views cannot do, and what the launcher does with them
description: RemoteViews take only some classes, reuse rows and layouts without clearing them, get their theme from the list around, and differ below Android 12
type: project
category: gotcha
date: 2026-12-24
updated: 2026-12-25
---
A widget is a description (`RemoteViews`) that the launcher turns into views in its own process.

**What it takes**
- Only classes marked `@RemoteView`. `Space` is not one, nor is `CheckBox` before Android 12. With one wrong tag the launcher shows an error in place of the widget.
- `lineSpacingExtra`, `maxLines` and `ellipsize` inside a `textAppearance` do nothing. Fonts given with `app:` attributes fall back to the system's.
- `android:clipToOutline`, calls such as `setViewLayoutWidth`, and a map of sizes need Android 12. Below that only a widget's own background rounds its corners, and only a ripple with a mask keeps to a shape.
- `previewImage` is loaded without the app's theme: no `?attr/` in it.

**What the launcher does**
- It uses a row again for another note. Whatever a row does not set stays from the note before; Keep itself has this flaw.
- With a map of sizes it may apply the smallest version first and the fitting one on top of the same views. Each version has to set all it differs in.
- Rows get the theme of the list they are in. A test that applies a row needs `ContextThemeWrapper(context, R.style.WidgetTheme)`.
- It tells the lists of two widgets apart by the `data` of the service's intent only.
- A fill-in intent on the root of a row goes through the list, whose selector draws the ripple. On a view inside, that view takes the touch.
- `widgetFeatures="reconfigurable"` puts a pencil over the corner of a widget that is being resized.
- It leaves 8 dp free on either side of a widget on a phone and 12 dp on a tablet. One that was given 260 dp has 236 dp there, and may take its smaller form. Keep's does as well.
- `getAppWidgetInfo(id)` can turn null while the widget is drawn, because somebody just removed it.

**The platform's themes press darker from Android 12 on** (20 %, Material Components 12 %). Set `android:colorControlHighlight`.

**How to apply:** open every layout on Android 8 as well (`LayoutsTest`), and compare widgets in a small host app rather than in the launcher. Use `am kill`, not `am force-stop`, for a cold start: Android 15 turns the widgets of a stopped app off.

**Evidence:** each point cost a wrong or empty widget while Keep's three were rebuilt on 2026-12-24.
