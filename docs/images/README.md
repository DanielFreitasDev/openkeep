# Regenerating the product gallery

The screenshots come from the Web build and the native Android client. The sync GIF uses two paired snapshots of the same checklist. Its delay is for reading and does not measure latency.

Use a disposable local OpenKeep server and a clean Android emulator with no personal accounts or notifications. Run the built Web app and API on one origin, with email sign-up enabled. These commands assume `APP_URL=http://127.0.0.1:18760`, `HOST=127.0.0.1` and `PORT=18760`. Use an isolated database and attachment directory. The [deployment guide](../DEPLOYMENT.md) covers server settings. The media script only connects to loopback.

From the repository root, install Node 24, pnpm 11, ImageMagick 7 with WebP support, the Android SDK platform tools and the [Android app](../../apps/android/README.md). Use Bash with one authorized emulator or set `ANDROID_SERIAL`.

```sh
pnpm install --frozen-lockfile
pnpm --filter @openkeep/e2e exec playwright install chromium
LAB=$(mktemp -d)
node scripts/readme-media.mjs seed "$LAB"
node scripts/readme-media.mjs web "$LAB"
adb reverse tcp:18760 tcp:18760
```

The seed command creates a fictional account, twelve notes and three labels. The temporary directory holds private sign-in details in `account.json` and raw PNGs. Keep it outside Git. The Web captures use Chromium, US English and a 1336 × 812 viewport. Use `node scripts/readme-media.mjs render-web "$LAB"` to refresh only the Web screenshots and tour. The Web and Android clients must show the same user.

Sign in on the emulator with that account at the loopback URL above. Keep the phone in portrait. Use the light theme, default font scale and grid view. Wait for synchronization and dismiss the keyboard before each capture. Run each command at the indicated screen.

```sh
# Board, with Saturday market first and Lemons unchecked
adb exec-out screencap -p > "$LAB/android-grid.png"
# Open Blue hour
adb exec-out screencap -p > "$LAB/android-editor.png"
# Open Saturday market
adb exec-out screencap -p > "$LAB/android-list.png"
# Back on the board, tap + to open the create menu
adb exec-out screencap -p > "$LAB/android-create.png"
# Close the menu and open the navigation drawer
adb exec-out screencap -p > "$LAB/android-drawer.png"
# Close the drawer, tap the search bar and dismiss the keyboard
adb exec-out screencap -p > "$LAB/android-search.png"
# Return to the board and switch to dark mode
adb exec-out screencap -p > "$LAB/android-dark.png"
# Return to the light board. This command checks Lemons in the browser.
node scripts/readme-media.mjs sync "$LAB"
# Wait until the phone shows the changed list, without editing it there.
adb exec-out screencap -p > "$LAB/android-after.png"
node scripts/readme-media.mjs render "$LAB"
```

Review the raw captures first. Ensure both clients reflect the actual change and the GIF crop includes the checklist. To repeat the sequence, uncheck Lemons before capturing the board again. The last command creates stripped WebP screenshots, two gallery compositions and two looping GIFs. Check both READMEs at narrow and desktop widths in light and dark mode. Limit the commit to the reviewed outputs. Remove temporary test credentials as part of lab teardown.
