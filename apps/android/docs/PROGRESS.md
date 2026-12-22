# Android progress

## RESUME HERE

V3 (visual, functional and behavioral parity with the Google Keep Android app
5.26.501.02.90) is in progress on branch `android/v3` in the worktree
`/home/daniel/desenvolvimento/projetos/kotlin/openkeep-android`. The maintainer
pre-authorized pushing to `main`, the release and the deploy once every check passes
with no known regression (2026-12-21). V6 Web progress files are out of scope.

Lab (all outside Git, `~/.local/share/openkeep-android-lab/v3`, source `env.sh`):

- Emulator `KeepRef` (API 35 Google APIs x86_64, 1080×2400, 420 dpi, font scale 1.0,
  en-US, gesture navigation, light, default wallpaper palette) on port 5580. Snapshot
  `keep-signed-in` holds the reference app signed in with the disposable test account
  bacurasdev2. Start it with
  `emulator -avd KeepRef -port 5580 -no-snapshot-save -no-audio -no-boot-anim -gpu swiftshader_indirect -no-window`.
- The reference app is installed from the four split APKs with `adb install-multiple`.
  Its account holds V6 "OKP" notes (leave them) and V3 "OKA" notes plus the labels
  Kitchen, Studio and Travel. Remove the OKA notes and labels when V3 ends.
- Lab server: `~/.local/share/openkeep-android-lab/server/start.sh` (port 18760,
  `adb reverse tcp:18760 tcp:18760`). `bin/seed.py` creates an account that mirrors the
  reference board; `mirror1.json` holds its synthetic credentials; `bin/oklogin` signs the
  debug app in from a clean state.
- Tools in `bin/`: `kui` (UI Automator find/tap/dump), `ktype`, `kcap DIR NAME`
  (screenshot + UI XML + view dump), `pair.py` (side by side, overlay, heat map and
  divergent pixel count), `iconmatch.py` (screen icon vs Material Symbols variants or every
  APK vector), `symbol.py` (Apache-2.0 Material Symbols paths at any weight, fill, grade
  and optical size), `apkicons.py`. Captures: `ref/` (reference), `before/` (OpenKeep
  before V3 fixes), `after/`.

Findings that drive the work (details in [the parity docs](parity/)):

- Typography: the reference uses Google Sans Text and Google Sans from the Play services
  font provider with TextView font padding. The provider also serves those families to
  OpenKeep when each Play services certificate is a separate set
  (`PaletteDump#probeFontProvider`). OpenKeep keeps the OFL Google Sans as fallback; the
  proprietary files are never bundled.
- Colors: background `surfaceContainer`, cards and search pill `surface`, create button
  and active drawer row `primaryContainer`, card outline `outlineVariant`, icons
  `onSurfaceVariant`, card body text `onSurface` at 71 %.
- Icons: most board icons equal Material Symbols Outlined (score ≤ 0.04); the sort icon is
  drawn in code by the reference and is closest to `swap_vert` weight 500 (0.15).
- Artwork stays original (DECISIONS #5): backgrounds reuse the Web line art, never the
  reference illustrations, logo or fonts.

V3 visual and behavioral rebuild is complete in commits `946c7e5..HEAD`; the measured
results, method and remaining differences are in [the V3 report](parity/V3-REPORT.md),
with the [icon](parity/ICONS.md) and [font](parity/FONTS.md) inventories. Checks run:
Android lint, unit and lab instrumented tests, `pnpm check`, `pnpm test`. README gallery
regenerated with the new interface.

Released as **v1.58.0** on 2026-12-22 (CI, release and VPS deploy green). The published
APK was downloaded, verified (signer `af14…b656`, version code 1058001) and installed over
the previous build on the lab emulator with the session and an offline-created note intact.
The reference test account was cleaned (OKA notes and V3 labels removed).

After v1.58.0 the maintainer asked for every motion to match Keep exactly, starting with
the create button (2026-12-22). Keep's `LongPressToggleFloatingActionButton` wraps
Material 3's expressive FAB menu, so the toolchain moved to Compose BOM 2026.12 /
material3 1.5 (AGP 9.5.3, Gradle 9.9.4, compile SDK 37.1, build tools 37) and the app
adopted `MotionScheme.expressive()`. The create menu now matches frame by frame (see the
V3 report). A signed 1.59.0 candidate installed over the published 1.58.0 with the
session and an offline-created note intact.

Motion capture method (lab `bin/recafter`, `bin/motioncmp.py`): start the debug app with
`--ef motionScale 10`; slow Keep with the system animator scales and a fresh process;
record with `adb emu screenrecord` (the device's `screenrecord` drops frames); compare
per-region progress curves. Re-record when a curve jumps to 0.8+ in its first 10 ms: that
run was not slowed.

v1.59.0 shipped the create menu (CI, release, deploy green; published APK verified and
installed over the previous build). After it, sheets became Material Components
BottomSheetDialogs (`KeepSheet`) and every alert a measured MaterialAlertDialog
(`KeepAlertDialog`, `DialogButton`), both found by reading the reference's window
animation ids with `dumpsys window` and resolving them with `aapt2 dump resources`.

v1.60.0 shipped sheets and dialogs. Then: spoken labels on the board, editor and search
match the reference; checking a list item moves it like Keep (see the V3 report). Lab note:
`bin/resetlist.py mirror2.json "OKP off list"` restores the mirror list through the API
between recordings; never leave the reference's V6 "OKP" notes changed (restore them by
hand in Keep, as done on 2026-12-22).

Next: re-measure unchecking, swipe to archive, drag, overscroll, predictive back, drawer,
search and selection on the expressive scheme; audit the remaining screens' spoken labels;
then
the open items in [ROADMAP.md](ROADMAP.md), including physical-device validation on the
S24 Ultra (font provider, real wallpaper colors, One UI font in settings).

## Earlier milestones

V1 and V2 built the native client (Kotlin + Compose, SQLite outbox, WorkManager, widgets,
signed release flow). See [TESTING.md](TESTING.md) and [RELEASE.md](RELEASE.md). No public
Android release has been published yet; `main` and the latest release are v1.57.2.
