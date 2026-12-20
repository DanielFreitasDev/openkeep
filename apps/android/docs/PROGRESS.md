# Android progress

## RESUME HERE

Use the `android/v2` worktree at `/home/daniel/desenvolvimento/projetos/kotlin/openkeep-android`. The app lives in `apps/android/` in the existing OpenKeep repository. The base is `0fa03ca` (published Web v1.57.2). The native source checkpoint is `ea7443a`. The current product gallery is in `75927b6`. Run `git log -8 --oneline` to include later documentation checkpoints. The original Web worktree and paused V6 have no changes from this effort.

- Reference inventory and checksums cover all four original APKs. REA MCP read their bytes. The local REA CLI, Apktool and APK Analyzer provided the package details. See [the static and runtime evidence](PARITY.md).
- Kotlin and Compose run the native board, with Android spans in the editor. The app uses OpenKeep Fastify API contracts with SQLite and WorkManager. The package is `dev.openkeep.android`. No backend changes or migrations are required for this build.
- The isolated lab uses JDK 21 via mise, SDK `~/Android/Sdk`, platform 36, emulator API 35 and local PostgreSQL. The test instance runs at `http://127.0.0.1:18760` with `adb reverse tcp:18760 tcp:18760`. The main AVD is OpenKeep35 (emulator-5572). Launch Android Studio in the Android module.
- Signed installation and the 1.57.2 to 1.58.0 offline update passed in a disposable AVD. The final APK checksum is `28c8d6fea3b25ec0bb58d4e578de3277fa1dbf5aaf5487014f133043f2794aa1`. The last rehearsal log is widget-verified.log. A synthetic reminder was delivered and the notification opened the correct note. The final widget fix was verified through the launcher.
- Logs and screen captures live outside Git at `~/.local/share/openkeep-android-lab`. The full audit is [TESTING.md](TESTING.md). For the Web README layouts see `gallery-v3.log` and the screenshots beside `server/check-gallery-final.mjs`.
- The release workflow uses the single Web release and builds a signed universal APK and AAB. Signing material exists in private local storage and in the GitHub release environment. Verify the public fingerprint via `apps/android/scripts/release-cert.sha256`. The owner recovery procedure is in [RELEASE.md](RELEASE.md).
- No main push, public APK, tag, GitHub Release or VPS deploy was performed. Local version 1.58.0 is a candidate. The latest public release is v1.57.2 at the checkpoint and lacks Android assets.
- Device validation and authorized production data are still required. Follow [ROADMAP.md](ROADMAP.md), [the remaining coverage](parity/MATRIX.md) and the acceptance checks in [TESTING.md](TESTING.md).

```sh
cd apps/android
./gradlew --no-daemon lintDebug lintRelease testDebugUnitTest assembleDebug assembleDebugAndroidTest
scripts/test-lab.sh "$HOME/.local/share/openkeep-android-lab/server"
cd ../..
apps/android/scripts/distribute.sh 1.58.0
apps/android/scripts/verify-apk.sh 1.58.0 dist-release
```

## Handoff to the Web V6

This worktree already has updated English and Brazilian Portuguese root READMEs, new Web and Android screenshots, a cross-device GIF and generation instructions in `docs/images/README.md`. Review those commits when integrating Android. Reuse these assets unless the Web interface has changed. Keep V6's worktree, database, local evidence and planning files intact.
