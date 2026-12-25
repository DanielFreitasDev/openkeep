# Testing the Android app

Use made-up data only. Keep captures, installers, databases and passwords of test accounts
outside the checkout.

## What there is

|Layer|Run it with|Covers|
|---|---|---|
|Unit tests|`./gradlew testDebugUnitTest`|Everything that needs no Android: reminders and recurrence, undo and checklist rules, search, ink, rich text, label rules, the order of notes|
|Lint|`./gradlew lintDebug lintRelease`|CI fails on errors. Warnings that stay are listed in the report under `app/build/reports`.|
|Instrumented tests|`scripts/test-lab.sh LAB`|The database and its upgrades, syncing, and the screens on a device, with their labels for screen readers|
|Comparison with Keep|See [Parity](PARITY.md#comparing-the-two-apps)|Look and motion|
|Installing an update|See below|What a user has on the device survives|

CI runs the first two and compiles the third. Tests on a device are run by hand.

## The lab

The instrumented tests need a server of their own.

1. Start an emulator with API 35 and set `ANDROID_SERIAL` to it.
2. Run the server and its database for this purpose alone, at `http://127.0.0.1:18760`.
   Create two accounts through its sign-up page. The first has the address `lab1@example.com`.
3. Put `account1.json` and `account2.json`, with the fields `email` and `password`, into a
   folder outside the checkout, together with a short recording:

   ```sh
   ffmpeg -f lavfi -i 'sine=frequency=440:duration=1' -c:a aac "$LAB/sample.m4a"
   ```

4. Run `scripts/test-lab.sh "$LAB"`. The passwords are inside the app only for as long as the
   tests run.

The server takes ten sign-ins a minute, so `SyncTest` runs in a minute of its own.

Run the tests once more at the size of a tablet. `TabletTest` only runs there, and some others only
on a phone:

```sh
adb shell wm size 2560x1600
adb shell wm density 320
scripts/test-lab.sh "$LAB"
adb shell wm size reset
adb shell wm density reset
```

## Things to know

- **Restarting the app.** `am force-stop` also cancels alarms and notifications, which a phone
  never does by itself. Use `am kill` to test what happens while the app is closed.
- **No network.** Taking back `adb reverse` leaves open connections alive. Block the port
  inside the emulator, or cold-start the app after taking it back.
- **Reminders.** Move the clock of the emulator instead of waiting. Set `auto_time` back
  afterwards.
- **Background work.** `cmd jobscheduler run -f` starts the periodic job only if the device's
  clock says that its time has come.
- **Notification permission.** The system asks twice at most. Reset it with
  `pm clear-permission-flags PACKAGE android.permission.POST_NOTIFICATIONS user-set user-fixed`.
- **Typing.** `adb shell input text` gives up after ten seconds, so long texts arrive cut off
  on a slow build.
- **Speed.** Debug builds are several times slower than what users get. Install the build type
  `benchmark` for everything that has to do with time.
- **Versions of Android.** Run the tests on API 26 too before a release that changes layouts or
  themes. Some resources and styles only fail there.
- **Navigation buttons.** Look at the main screens with three buttons as well as with gestures:
  `cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.threebutton`.
- **The keyboard** of an emulator sometimes shows as a thin bar after a restart, as if a hardware
  keyboard were connected. Restart the emulator once more before comparing anything.
- **Finding views.** UI Automator remembers old ones. The helpers in `Shown.kt` look again
  until the screen has settled.

## Installing an update

Do this before every release that changes the database or the way changes are sent.

1. Install the published version and sign in to two accounts.
2. Block the network. In both accounts, edit a text, check an item, add a picture and a drawing,
   and archive and delete a note. Have a reminder due in a few minutes.
3. Install the new build over it with `adb install -r` and do not open it. The reminders of both
   accounts have to go off.
4. Open it, still without a network. Everything from step 2 is there, and the drawing opens.
5. Give the network back. Check with the API that the changes of both accounts arrived, each of
   them once.

For the signed installer follow [release operations](RELEASE.md#build-and-verify-locally).

## Not covered

- Physical devices: camera, microphone, launchers other than the emulator's, battery.
- Physical tablets and foldables, and what a hinge changes.
- Long outages with hundreds of changes, a full disk, and power loss during an update.
