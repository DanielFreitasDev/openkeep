# Icons

What OpenKeep draws, and where it comes from. The [validation report](V3-REPORT.md) says how the
screens that show them compare.

|Where|Files|
|---|---|
|Board, drawer, search, labels, settings and reminders|`res/drawable/board_*.xml`|
|Note, its bars and sheets, recordings and files|`res/drawable/editor_*.xml`, `sheet_check.xml`|
|Drawing|`res/drawable/ink_*.xml`, `grid_*.xml`|
|What only OpenKeep has|`res/drawable/extra*.xml`|
|Collaborators|`res/drawable/collab_*.xml`|
|The create menu and the account menu, which Compose draws|`KeepIcons.kt`|
|Launcher, splash and notifications|`notebook*.xml`|

## Sources

- **Google's action icons.** Most of the icons in Keep are the Material icons Google uses in all of
  its apps. OpenKeep has the same outlines, as the Web app does (`apps/web/src/assets/icons`). Their
  names in Keep begin with `quantum_gm_ic_` or `gs_`.
- **Material Icons**, the set before Material Symbols, also under the Apache License 2.0. The person
  without a picture in the list of collaborators is its `account_circle`.
- **Material Symbols**, from the variable font Google publishes under the Apache License 2.0. They
  stand in for the icons Keep draws itself and for what only OpenKeep has.
- **Our own drawings:** the app's icon, the arrows of a repeating reminder (`board_repeat.xml`), the
  cross that closes a banner (`board_banner_close.xml`, a bitmap in Keep), and the pictures on the
  backgrounds. Keep's name, logo and background art are not copied (decision 5 in
  [DECISIONS.md](../../../../docs/DECISIONS.md)).

## Where they differ

An icon was matched by drawing the candidates at the size on the screen and comparing them with
Keep's, pixel by pixel. The screens made of them then have to be equal as a whole.

|Icon|In Keep|In OpenKeep|
|---|---|---|
|Bold, italic, underline, clear formatting|Its own drawings|The nearest Material Symbols, with slightly other outlines|
|Empty screens (bulb, label, bell, bin)|A color and size of its own|The same color and size, and up to 2,000 pixels along the edge that differ|
|Chip of a reminder|The Google Tasks logo|An alarm clock, as OpenKeep keeps the reminder itself|
|Bar of an open note (add, palette, undo, redo, text format), pin and archive in its header|Bitmaps for screens of 480 dpi, which others scale|The same outlines as vectors. On a screen of 420 dpi 40 to 630 pixels differ along the edges of each, and none by more than a quarter of full contrast.|
|Cross of an item, box of a suggestion|The same|The same|
|Pen in the picture viewer|A bitmap|The same outline as a vector, about 360 pixels at the edge|
|Cross of a banner|A bitmap|The same cross as a vector, about 300 pixels at the edge|
|Extras|None|Material Symbols, in the parts of the app that hold OpenKeep's extras|
