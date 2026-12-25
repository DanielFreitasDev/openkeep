# Validation report

How close the Android app of version 1.63.0 is to Google Keep 5.26.501.02.90, measured on
2026-12-23 and 2026-12-24. [Parity](../PARITY.md) explains the differences that are on purpose. What
was not measured is [at the end](#not-compared-yet).

## Environment

|Setting|Value|
|---|---|
|Devices|Two emulators with the same image: API 35, Google APIs, x86_64 with ARM64 translation|
|Screen|1080 × 2400 px, 420 dpi (2.625 px per dp)|
|Font scale and display size|1.0, default|
|Language|en-US|
|Colors|Dynamic, from the same wallpaper, standard contrast|
|Navigation|Gestures; the main screens also with three buttons|
|Reference account|A disposable Google account with made-up notes|
|OpenKeep account|A made-up account on a private server, with the same notes|

## Method

- The same script plays on both devices: the same touches, keys and pauses, and a picture of the
  screen after each step. There are 455 such pairs in 64 scripts.
- A pixel differs if one of its color channels is more than 2 of 255 apart. The whole screen counts,
  without masks. The status bar shows the clock and the notifications of each device, so its
  share is told apart.
- For each pair the private lab keeps Keep's picture, OpenKeep's, one laid over the other, a map of
  the differences, and the numbers. Keep's pictures are not published.
- Positions, sizes, colors and states were also read from the views of both apps on the device, and
  from Keep's resources and code. The [component notes](COMPONENTS.md) have what was found.

**Keep against itself.** Playing a script twice on Keep gives the noise of the method. The pictures
of cards, notes and of opening and closing them were equal to the last pixel below the status bar.
With three buttons 18 of 19 were, and the board differed by 4,224 pixels. In the label editor the
suggestions of the keyboard change from run to run, which alone makes 4,616 pixels or more.

## Results

"Below the status bar" counts pixels; the last column names all that remains. 57 of the 455
pairs do not differ in a single pixel there.

|Screen|Pairs|Below the status bar|Whole screen|What remains|
|---|---:|---:|---:|---|
|Board in two columns|19|8,022–10,601|0.46–0.52 %|The product's name in the search field, the letter for the account's picture|
|Board in one column|1|20,802|0.91 %|The same, and a scroll bar that was still fading|
|Selection, its menus, colors and tips|16|0|0.10–0.14 %|Nothing|
|Note with text or a list|47|2,108–2,812|0.18–0.28 %|Smoothing along the edges of icons|
|Note with a color|5|5,699–11,246|0.32–0.54 %|The same, and reminders are named differently|
|Finding in a note|20|1,223–1,425|0.17–0.20 %|Edges of icons|
|"Add" sheet|2|792–981|0.14–0.16 %|Edges of icons|
|"Background options" sheet|5|87,307–88,209|3.47–3.53 %|The background pictures are OpenKeep's own|
|Deleting checked items, the question|1|2,197|0.19 %|Edges of icons|
|Label picker|10|0, once 7,332|0.11–0.40 %|Suggestions of the keyboard|
|Notes of a label, its menu and dialogs|13|0–3,233|0.11–0.24 %|Edge of the large icon|
|Reminder dialogs|31|0 in 23 of them|0.10–1.70 %|The name of the service, and one keyboard|
|Clock of the reminder|2|7,181|0.39 %|The current time|
|Settings|4|0 or 38,810|0.12–1.63 %|The section "OpenKeep extras"|
|Drawer|5|10,752–23,082|0.60–0.99 %|Product name, and "OpenKeep extras"|
|Archive|4|32,436–46,881|1.51–2.84 %|Notes that only one account has|
|Picture viewer|26|0–164,809|0–6.46 %|Edges inside a picture that is scaled: it lies a fraction of a pixel off|
|Drawing editor|26|2,101–36,615|0.23–1.58 %|Edges of icons, and of the grid of dots|
|Strokes in a drawing|8|11,817–17,159|0.66–0.82 %|Edges of strokes; the ink is OpenKeep's own|
|Collaborators|10|2,337–69,088|0.26–2.84 %|Letters for pictures, and the addresses|

Larger numbers in the raw data have one of these reasons:

- **Background pictures.** A note with one differs over half of the screen or more, because the
  pictures are different ones.
- **One more row.** "OpenKeep extras" makes a note's menu taller, so all of its rows are higher up.
- **Different notes.** The two accounts did not hold the same notes in the trash, or a script had left
  something behind on one side. Such pairs show the layout, but their numbers mean nothing.
- **The veil.** Some pairs with a dimmed screen were taken while the dimming still ended at a
  different time. That was fixed afterwards and checked by eye, not measured again.

Dark theme: the collaborators' screen differs by the same letters and addresses. The board, notes,
sheets and dialogs were compared in the dark on December 23 and corrected; there is no complete
second round.

## Motion

OpenKeep moves with the classes and resources that move Keep: container transforms, bottom sheets,
dialogs, the create menu and the snackbar are the same components with the same durations and curves,
read from Keep and checked by [`MotionTest`](../../app/src/test/java/dev/openkeep/android/MotionTest.kt)
where the app has to do the arithmetic itself.

|Transition|How it moves|Measured on the devices|
|---|---|---|
|Opening a note|Container transform, 500 ms, emphasized curve, the board dims by 32 %|At rest after 445 ms, Keep after 508 ms, on the same path|
|Closing a note|Container transform, 400 ms|377 ms, Keep 373 ms|
|A new note|Fades through|872 ms with the keyboard, Keep 916 ms|
|Create menu|Material 3's expressive springs|Dimming after 10, 20, 30, 40, 60 ms: 0.30, 0.60, 0.69, 0.83, 0.95; Keep 0.21, 0.51, 0.71, 0.83, 0.94|
|Checking an item|The item fades for 250 ms where it is, the others move at once with a decelerating curve|Read from Keep's code; the recordings agree|
|Settings, labels|In 350 ms from 8 % below, out in 250 ms|Read from Keep's code|
|Sheets and dialogs|Material Components' own|Same resources in both apps|
|Snackbar|In 500 ms, out 250 ms, 8 s on the screen|Read from Keep's code|

The first three rows were filmed with an optimized build on December 23, before the last changes to
the editor.

**A correction:** version 1.61.0 moved a checked item for 640 ms after a pause of 35 ms. That came
from slowed recordings and was wrong. It is 250 ms without a pause.

## Devices

- **Three navigation buttons:** 19 pairs, from the board to landscape. What differs is what differs
  with gestures.
- **Landscape and turning the device:** board, selection, notes, sheets, settings, pictures and
  drawings. Selections, menus, typed text and drawings survive.
- **Android 8:** the instrumented tests pass, and the main screens were looked at. Keep does not run
  there.
- **Small screens:** checked for themselves; there is no second app to compare with.

## After 1.63.0

Measured on 2026-12-24 with the same devices and notes. "Clearly" counts the pixels in which a color
channel is more than 40 of 255 apart.

|Widget|Pixels that differ by more than 8|Clearly|What remains|
|---|---:|---:|---|
|Quick capture as a bar|18–19|0–7|Edges of icons|
|Quick capture as a flower|299–676|0–18|Edges of the shape and of icons|
|Quick capture, smallest form|3,794–3,820|3,210–3,247|The name and the mark|
|Collection of notes|272–12,216|0–4,009|The picture in a note is sharper|
|Single note with text or a list|0–228|0|Nothing one can see|
|Single note with a picture|112,499–112,606|48,557–48,750|The picture is sharper|
|Samples in the launcher's list, with Keep's texts|137–2,220|0|Edges of icons|
|Shortcuts of the app icon|3|0|Nothing one can see|

The ranges span the light and the dark theme. What a finger presses looks the same as well, in the area
it covers and in its color.

**Notes opened from outside.** Opening one, and leaving it with Back, by gesture, with the arrow, by
archiving or deleting it, was filmed on both devices with slowed animations. The steps and their order
are the same. With the app already in memory the system reports a note as shown after 0.46 to 0.47 s,
and after 0.38 to 0.40 s in Keep. The computer under the emulators was busy.

**Backgrounds.** The nine pictures are OpenKeep's own and fill a note, its card and its widget the way
Keep's do. A note was compared on the board in both layouts, open, with the keyboard, in the sheet
where one chooses it and in the widget: everything but the picture is in the same place. Text over
them was measured as well. By day it falls short of a contrast of 3:1 on at most 0.5 % of a scene, in
Keep on up to 8 %. By night it is at most 0.7 %, in Keep up to 4 %.

**Large screens.** Compared at 1280 × 800, 800 × 1280 and 1600 × 1000 dp, on emulators made to look like
tablets: the board beside a note, the divider between them, popups, dialogs and screens in a column,
by day, by night and from right to left. Views are in the same places and of the same sizes but for
the differences in [PARITY.md](../PARITY.md#large-screens). These screens are not in the tables.

**Searching** was compared by what it finds and in which order, by where the board begins and ends, and
by the motion and the colors of its bar.

**The page of the accounts** was compared open, folded, scrolled, in landscape, in the dark theme, at font
scales from 1.0 to 2.0 and in Portuguese. Keep was signed in to a single account; how several look comes
from its code.

## Reference behavior that changed during the study

Keep's servers switch parts of it on and off:

- The header of a note went from pin, reminder and archive to pin, collaborator and archive, and
  "Reminder" moved into the menu. OpenKeep has the current layout, and the former one while sharing
  is turned off.
- Since December 24 a long title has a button that clears it. OpenKeep has it as well.

## OpenKeep-only screens

The address of the server, signing in, creating an account, resetting a password, two-step codes,
signing in through the browser and the list of accounts have no counterpart in Keep. They use the
fonts, colors, shapes and sheets of the rest and are not part of the numbers above. What was checked:
the address in all the forms people type it, a server that does not answer, a wrong password, both
themes, turning the device while typing, and the way through the browser.

## Checks run

|Check|Result|
|---|---|
|Unit tests|160 pass|
|Lint, debug and release|No errors|
|Instrumented tests, API 35 at the size of a phone and of a tablet, and API 26|160 pass; 4 more, for what other apps ask for, only ran at the size of a phone|
|Update from 1.61.0 with changes made offline in two accounts|Reminders of both ring before the app is opened, and every change arrives once|
|One note changed on both sides, 276 pairs of changes|The device and the server agree after each, and nothing keeps waiting|

## Not compared yet

- All 455 pairs again with the published build. The numbers above were taken while the last
  defects were being fixed, so some screens are closer today than the table says.
- The motion of the rebuilt editor, of labels, the drawer, pictures and drawings with an optimized
  build. Until now their durations and curves come from Keep's code.
- The dark theme from beginning to end.
- A physical tablet or foldable.
- Keep in Portuguese and Spanish. The words come from its translations, but the screens were
  compared in English only.
- The page of the accounts with several accounts in Keep.
- Widgets at sizes that a phone's home screen does not offer.
- A physical phone. Camera, microphone, stylus and battery have only met the emulator.
- What a screen reader says beyond the board, the editor, its sheets, search, sharing and
  collaborators.
