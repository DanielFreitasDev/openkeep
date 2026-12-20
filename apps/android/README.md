# OpenKeep for Android

Native Kotlin client for the same OpenKeep account and REST server as the browser. Open this directory in Android Studio as a Gradle project. This tree is under validation. Keep the Web app available and use a test account until [outstanding gaps](docs/parity/MATRIX.md) have been resolved. A green build alone does not establish Keep parity or production readiness.

## Build

Use JDK 21, Android SDK Platform 36 and Build Tools 35.0.0 and 36.0.0. Set `JAVA_HOME`, add its bin directory to PATH and set `ANDROID_HOME`. The wrapper pins Gradle 8.13 with a SHA-256 checksum. Kotlin 2.1.21 and Android Gradle Plugin 8.11.1 compile for Java 17.

```sh
cd apps/android
./gradlew lintDebug lintRelease testDebugUnitTest assembleDebug assembleDebugAndroidTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Use [release and recovery](docs/RELEASE.md) for a signed APK, SHA-256 and AAB. For an owner build from the repository root use `apps/android/scripts/distribute.sh VERSION`, replacing VERSION with the shared stable semantic version. The output directory is `dist-release/`. Android 8.0 or newer is required. Debug installs as `dev.openkeep.android.debug`. Release uses `dev.openkeep.android`. Both coexist with Keep. To upgrade, verify the digest and signer first, then run `adb install -r dist-release/OpenKeep-Android.apk` without uninstalling. Never remove an app with pending local edits.

## Connect

Enter the same HTTPS origin used by the Web client, without a path. Use your OpenKeep email and password. New accounts and Google connections are managed on the Web. For the isolated local API, forward its port using `adb reverse tcp:18760 tcp:18760` and sign in at `http://127.0.0.1:18760`. Cleartext is limited to loopback. Verify notes on the board before disconnecting.

Tap + to create a note. Long press a card to select it. The drawer includes a manual refresh. The account menu switches theme and signs out. OpenKeep extras use services configured by the instance owner. A service request can fail when that service has not been enabled. The home screen widget can switch between a collection and one note via its settings button.

- [Architecture and contracts](docs/ARCHITECTURE.md)
- [Local storage and recovery](docs/OFFLINE.md)
- [Test procedure and results](docs/TESTING.md)
- [Static and visual evidence](docs/PARITY.md)
- [Session checkpoint](docs/PROGRESS.md)
