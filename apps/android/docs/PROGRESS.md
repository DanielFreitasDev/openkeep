# Android progress

Where the work on the Android app stands, for whoever goes on with it. What the app does is in
[PARITY.md](PARITY.md), how it is built in [ARCHITECTURE.md](ARCHITECTURE.md), and what is left in
[ROADMAP.md](ROADMAP.md).

## RESUME HERE

The goal is an app that nobody can tell from Google Keep for Android 5.26.501.02.90, except where
[PARITY.md](PARITY.md) says so. The maintainer asked for this on 2026-12-21, and a day later for
every motion to be the same, with the same tools and libraries. Publishing is pre-authorized as long
as every check passes and no regression is known.

The app was therefore rebuilt from the classes that Keep is made of: Android views, Material
Components and Glide. Compose holds the state and draws what only OpenKeep has. The decision and its
reasons are in
[the learning notes](../../../docs/learning/decision-android-built-from-keeps-views.md).

Work stopped on 2026-12-25 with everything on `main`, the only branch, and 1.64.0 on its way out. Open,
in this order:

1. See that the release of 1.64.0 went through. Download its installer, check it with
   `scripts/verify-apk.sh` and install it over 1.63.0: the session, a note written offline and a widget
   that shows a note have to survive that.
2. Run the instrumented tests from beginning to end at the size of a phone, of a tablet and on
   Android 8. The last two changes only had the tests of the classes they touch.
3. Compare with Keep what [the validation report](parity/V3-REPORT.md#not-compared-yet) names: every
   screen again, by day and by night, and the motion with an optimized build. Fix what turns up, and
   put the new numbers into the report.
4. What the [roadmap](ROADMAP.md#to-improve) wants improved.
5. Clear the lab of test notes, widgets and accounts, and write the final report.

The Web app's own progress files are out of scope here.

## The lab

All of it is outside Git, in `~/.local/share/openkeep-android-lab/v3`. Source `env.sh` first.

|What|Where|
|---|---|
|Keep|Emulator `KeepRef`, port 5580, signed in with a disposable Google account|
|OpenKeep|Emulator `OKRef`, port 5582, signed in to a mirror of the same notes|
|Server|`../server/start.sh`, port 18760, with a database container of its own|
|Tools|`bin/`: start the emulators, build and install, tap and read the screen, touch with several fingers, read the views' properties, sample them during a motion, compare two pictures|

Both emulators run API 35 at 1080 × 2400 px, 420 dpi, font scale 1.0, en-US, with gesture
navigation, the standard contrast and the same wallpaper. Both have to stay that way: the contrast
alone changes every color.

The reference account holds notes that begin with "OKP". They belong to the comparison of the Web
app. Put them back if a measurement changes them, and use notes of your own for everything else.

## Releases

|Version|Date|What it brought|
|---|---|---|
|1.58.0|2026-12-22|Look, layout and behavior measured against Keep|
|1.59.0|2026-12-22|The create menu, with Material 3's expressive motion|
|1.60.0|2026-12-22|Sheets and dialogs made of Material Components|
|1.61.0|2026-12-22|Spoken labels and the motion of a checked item|
|1.62.0|2026-12-24|Work on the Web app; nothing changed for Android|
|1.63.0|2026-12-24|Every screen rebuilt from the classes Keep is made of, and everything but signing in works offline|
|1.64.0|2026-12-25|Two panes on tablets, Keep's widgets, scenes for backgrounds, Keep's rules for searching, and a loss of text fixed|

The published installers up to 1.61.0, and 1.63.0, were downloaded, verified and installed over the
one before, with the session and a note written offline still there.

What is new in 1.64.0:

- Google's page for the accounts, and the swipe that changes them.
- Keep's three widgets with their setup, and the shortcuts of the app icon with their pictures.
- Notes that are opened from outside are alone in their window. Other apps can ask for a new note, a new
  list or a search.
- Nine scenes of our own for the backgrounds.
- Large screens: Keep's two panes, its popups and columns, and a note in a window of its own.
- Screens that read from right to left.
- Notes go where Keep puts them when they are pinned, archived or restored, also with Undo.
- The search reads words, signs and phrases by Keep's rules, finds notes by what they are about, and
  moves and colors its bar like Keep's.
- Turning the device keeps the notes, the dialogs and the menu of the "+" button on the screen.
- The keyboard and the focus follow Keep's rules, also with a hardware keyboard.
- **Buttons out of sight, fixed:** in the archive, the trash, the reminders and the notes of a label,
  the bar for chosen notes stayed empty once the list had been scrolled. 1.63.0 does this.
- **A loss of text, fixed:** whoever went on writing in a note while a change to it arrived from
  somebody else took that change back. Every version up to 1.63.0 does this.
- **Back, fixed:** on Android 8 to 12 it left the app when the drawer was open and the device had been
  turned. 1.63.0 has the same code.

**A mistake in 1.61.0:** a checked item took 640 ms to move, after a pause of 35 ms. Keep takes
250 ms and does not wait. The time had been read from slowed recordings, and Keep's code says
otherwise. Later versions have the right time.

## Earlier milestones

V1 and V2 built the native client: the database on the device, sending changes in the background, a
widget and signed releases.
