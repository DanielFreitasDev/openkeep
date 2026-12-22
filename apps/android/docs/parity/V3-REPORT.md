# Android V3 validation report

V3 rebuilt the native client's look, layout and motion against Google Keep 5.26.501.02.90
running on the same emulator with the same notes. This report states the method, the
environment, the result for each screen and what still differs. Raw captures, side-by-side
images, overlays and heat maps are in the private lab (`~/.local/share/openkeep-android-lab/v3`:
`ref/` reference, `before/` OpenKeep before V3, `after/` OpenKeep after V3, `motion/`).

## Environment

|Setting|Value|
|---|---|
|Device|Emulator `KeepRef`, API 35 Google APIs x86_64 with ARM64 translation, Play services 24.23|
|Screen|1080 × 2400 px, 420 dpi (2.625 px per dp), portrait|
|Font scale and display size|1.0, default|
|Locale|en-US|
|Theme|Light and dark (system), dynamic color from the default wallpaper|
|Navigation|Gesture navigation, status bar 136 px, navigation inset 63 px|
|Accessibility|No services enabled|
|Reference account|A disposable test Google account with synthetic "OKP" (Web V6) and "OKA" (V3) notes|
|OpenKeep account|A fictional lab account seeded to mirror the reference board (`bin/seed.py`)|

## Method

- Reference geometry comes from UI Automator dumps of the reference (it is a View app, so
  bounds are exact) and from pixel measurements of its captures; colors were mapped to
  dynamic roles with a palette dump of the same device (`PaletteDump`).
- Every comparison is full-frame first, without masks, with tolerance 16 per channel
  (`bin/pair.py`), then per component. The reference against itself measures 0.00 % on an
  idle screen and 0.72 % across two launches (scrollbar and lockup timing); differences
  below that floor are noise.
- Type sizes were derived from glyph widths rendered with the provider's own font files;
  icons from coverage matching (see [ICONS.md](ICONS.md)); motion from screen recordings at
  a 10x animator duration scale, divided back to real time.
- Where data or dynamic state differ (archived notes the mirror lacks, the clock, the
  account initial), the difference is named in the table rather than masked.

## Results

Divergent pixels over the whole frame, before and after V3, on the same data. "Before" is
the build at the start of V3; dashes mean the earlier build showed a different screen.

|Screen|Before|After|What remains|
|---|---:|---:|---|
|Board, grid, light|22.8 %|3.1 %|Account disc color and hint wording (OpenKeep's), glyph antialiasing; cards 2.4–3.2 % each|
|Board, list layout|—|4.9 %|Hint wording, avatar, antialiasing|
|Board, dark|10.2 %|6.3 %|Reference captured during its launch lockup; cards match|
|Selection bar|17.9 %|5.4 %|Selected card ring antialiasing, avatar|
|Create menu (speed dial)|29.5 %|structure equal|Item order, colors, sizes and the anchored close button match|
|Drawer|25.2 %|2.8 %|OpenKeep lockup; no Keyboard shortcuts row; OpenKeep extras section|
|Text editor|3.1 %|0.29 %|Below the launch noise floor|
|Checklist editor|12.2 %|1.1 %|Clock, one pixel row offsets|
|Editor, dark checklist|—|1.6 %|Reference header showed its collaborator action|
|More menu|—|same rows|Keep's rows and order plus one "OpenKeep extras" row at the end|
|Add sheet|41.9 %|same rows|Keep's five rows plus OpenKeep's "Add list below text" and "Attach file"|
|Palette|62.7 %|15.4 % of the sheet|Background thumbnails are OpenKeep's own line art|
|Formatting bar|—|close|Bold, italic, underline and clear glyphs are the nearest open symbols|
|Reminder sheet|—|same rows|Subtitle names OpenKeep; repeat choice is an extra row|
|Search zero state|11.5 %|6.5 %|The reference account has archived reminders, drawings and more Things|
|Section views (Reminders)|2.3 %|0.7 %|Title drawn with Google Sans instead of Product Sans|
|Trash banner and menu|—|structure equal|Retention text follows the server setting|
|Delete confirmation|absent|same dialog|"Delete note?" with Keep's warning; the period follows the server setting|
|Settings|—|2.4 %|Theme dialog style|
|Label editor|—|1.4 %||
|Label picker|—|1.8 %|One label's checked state changed between captures|
|Collaborators|—|1.7 %|Account addresses differ|

## Typography

See [FONTS.md](FONTS.md). The reference draws with Google Sans Text and Google Sans from the
Play services font provider. OpenKeep now asks the same provider (with its public
certificates), so devices with Play services render the same files; the files are never
bundled or copied, and the OFL Google Sans stays as the fallback. Card body text follows the
reference's measured line grid (`KeepText`); titles, drawer rows, search, sheets and settings
use the sizes and weights measured on screen.

## Color

Dynamic roles as the reference uses them: board background `surfaceContainer`, cards
`surface`, search pill `surfaceBright`, create button and active drawer row
`primaryContainer` (expanded close button `primary`), card outline `outlineVariant`, icons
`onSurfaceVariant`, section headings `onSurface`, card body `onSurface` at 71 %, chips
`surfaceContainerHighest` on default notes and a white veil on colored ones (58 % light,
14.5 % dark), default sheets surface at tonal elevation 1. Settings use the reference's
static Google Material palette, as the reference does.

## Motion

|Transition|Reference|OpenKeep|
|---|---|---|
|Open a note|Container transform, about 450 ms, 50 % at 226 ms, 90 % at 403 ms, board dims to 27 %|Shared-bounds transform, 500 ms, 50 % at 218 ms, scaled content and 27 % scrim|
|Close a note|About 320 ms to 90 %|400 ms, 90 % at 319 ms|
|Launch|Product lockup centered in the search pill, actions hidden, then the hint|"OpenKeep" for 1.5 s, actions hidden, then the hint|
|Create menu|Material 3 FAB menu on the expressive motion scheme: the 80 dp square morphs into the close circle, the icon swaps add→close half-way at 36 dp, items unfold in a stagger, the scrim dims the system bars; a long press also opens it|Same component and scheme (material3 1.5). Scrim progress at 10/20/30/40/60 ms: open 0.21/0.51/0.71/0.83/0.94 vs 0.30/0.60/0.69/0.83/0.95; close 0.02/0.14/0.21/0.39/0.59 vs 0.04/0.15/0.31/0.44/0.69. Close icon 55×55 px at the same position. Spoken labels equal ("Create a note", "New image note", …)|

|Sheets (more, add)|Material Components BottomSheetDialog: window `Animation.Material3.BottomSheetDialog` (enter 20 % lower, fade in, 400 ms emphasized; exit 350 ms), 32 % dim, sheet `surfaceContainerLow`, last row on the navigation bar|Same dialog class and window resource (identical durations, curve and dim in both APKs); sheet color, scrim color and row positions equal to the pixel|
|Alert dialogs|MaterialAlertDialog: window `MaterialAlertDialog.Material3.Animation` (fade and scale from 80 % in 400 ms, emphasized-decelerate; 150 ms fade out), 32 % dim, panel 898 px wide at 1080 px|Same window resource and dim; panel, padding, buttons and message (14.25 sp) rebuilt to the measurements: 0.89 % of the screen differs ("Delete note?"), Keep against itself 0.72 %|

|Check a list item|The item stays in place, box checked, holding its height ~35 ms; the rows below then glide over it (decelerate, ~640 ms) and it fades out by ~300 ms; the new row in "Checked items" appears one row lower and rises with them|Same sequence (`LeavingItem`, `keepPlacement`): curve fitted to the reference's rows (mean squared error 0.005), confirmed in the app's own frame log (682 ms at 1x, 6,775 ms at 10x). The emulator's software renderer shows OpenKeep's frames late, so its video curve lags; the final checked layout differs by 0.68 %|

Not yet compared frame by frame: unchecking, swipe to archive, drag reordering, overscroll,
predictive back, drawer, search and selection transitions. The whole app now
runs on the expressive motion scheme the create menu revealed, so these need re-measuring
against it. Spoken labels on the board, the editor, its sheets and search now equal the
reference's accessibility tree (screens not yet audited: drawer contents, settings, labels,
collaborators, reminders).

## Reference behavior that changed during the study

After the reference synced its remote configuration, its editor header switched from pin,
reminder and archive to pin, collaborator and archive, and Reminder moved to the top of the
more menu. OpenKeep follows the current layout while sharing is enabled. Both layouts are
captured (`editor-more`, `editor-more-v2`).

## OpenKeep-only screens

Server selection, sign-in, account creation, password reset, two-factor code, browser
sign-in (passkeys and providers), saved servers and the account switcher have no reference
counterpart. They use the same fonts, colors, shapes and sheets as the rest of the client.
Validated: address normalization, invalid address and unreachable server messages, the
instrumented browser sign-in and session tests.

## Functional checks run

`./gradlew lintDebug testDebugUnitTest assembleDebugAndroidTest` (0 lint errors, 17 unit
tests), `scripts/test-lab.sh` against the lab server (17 instrumented tests in two runs),
`pnpm check`, `pnpm test`. The editor honors the account's Add new items to bottom, Move
checked items to bottom, rich link previews and sharing settings.
