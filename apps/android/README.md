<div align="center">

<img src="../web/public/keep@2x.png" width="80" height="80" alt="OpenKeep logo">

# OpenKeep for Android

**A native notes app for your own OpenKeep server, built to look, move and feel like Google Keep.**

[![Download APK](https://img.shields.io/badge/Download-APK-3DDC84?logo=android&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk)
[![Latest release](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver&label=release)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Android 8.0+](https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white)](#install)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.2-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org)
[![Material Components](https://img.shields.io/badge/Material%20Components-1.14-4285F4?logo=materialdesign&logoColor=white)](https://github.com/material-components/material-components-android)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](../../LICENSE)

**English** · [Português (Brasil)](README.pt-BR.md)

[Install](#install) · [Features](#features) · [Build from source](#build-from-source) · [Documentation](#documentation) · [OpenKeep home](../../README.md)

</div>

<p align="center">
  <img src="../../docs/images/android-grid.webp" width="24%" alt="Notes board with pinned colored notes">
  <img src="../../docs/images/android-create.webp" width="24%" alt="Create menu open with Image, Drawing, Audio, List and Text">
  <img src="../../docs/images/android-list.webp" width="24%" alt="Saturday market checklist in the editor">
  <img src="../../docs/images/android-dark.webp" width="24%" alt="Notes board in the dark theme">
</p>

OpenKeep for Android is the mobile client of [OpenKeep](../../README.md), the self-hosted notes app. It signs in to the same account as the web app, keeps a full copy of your notes on the phone and syncs every change both ways. The interface follows Google Keep 5.26 for Android screen by screen. It is made of the same building blocks as the original, and its layout, colors, icons, type and motion are measured against it.

> [!NOTE]
> OpenKeep is an independent open-source project. Google does not sponsor, endorse or operate it. Google Keep is a trademark of Google LLC.

## Features

| | |
|---|---|
| **Notes as in Keep** | Text notes with rich formatting, checklists with drag to reorder, images and audio recordings. Pin, color, background scenes, labels, archive and trash. |
| **Drawings** | Pen, marker and highlighter with Keep's stroke widths and colors, an eraser, selecting and moving strokes, grids and zoom. Draw on a photo, too. |
| **Search that knows your notes** | Filter by type, label, color and the people you share with. The *Things* section groups notes about books, food, movies, places and more, as Keep does. |
| **Reminders** | Quick times such as *Later today* and *Tomorrow morning*, a date and time picker and repeating reminders. They ring to the minute for every account on the phone, also while the app is closed, and offer *Mark completed* and *Reschedule*. |
| **Works offline** | Every note lives on the phone. Write, draw, add pictures, label and share without a connection; everything syncs when the network returns. If a note changed on two devices, both changes are joined by Keep's rules. |
| **Sharing** | Add collaborators by email, with an OpenKeep option for people who may only read. Save text, links, pictures and recordings from other apps, into any of your accounts, and let them begin a note for you. |
| **Your server, your accounts** | Sign in with email and password, an identity provider or a passkey in the browser, with two-step verification. Keep several accounts and servers on one device. |
| **On the home screen** | Keep's three widgets: a collection of notes, a single note whose items you can check, and quick capture. Launcher shortcuts start a text note, a list, a recording or a photo. |
| **Large screens** | On a tablet the board and the open note stand side by side, with a line to drag between them. Menus open at their button, and a note can have a window of its own. |
| **Hardware keyboard** | Keep's shortcuts for writing, moving between notes and searching. |
| **Light and dark** | Follows the system theme and wallpaper colors, or set it per app. |

<p align="center">
  <img src="../../docs/images/android-editor.webp" width="24%" alt="Blue hour note open in the editor">
  <img src="../../docs/images/android-search.webp" width="24%" alt="Search with types, labels, things and colors">
  <img src="../../docs/images/android-drawer.webp" width="24%" alt="Navigation drawer with labels, archive and trash">
</p>

### Faithful to Keep, by measurement

Keep is made of Android views, Material Components and Glide, so OpenKeep's screens are too: text wraps, lists settle and sheets move the way they do there because the same code does it. Whole screens are then compared with Keep on the same emulator, with the same notes, pixel by pixel. Where OpenKeep must differ, the difference is deliberate and recorded:

- **Sign-in** asks for your server address, because OpenKeep runs on your own instance.
- **Brand**: the app has a name of its own and the lightbulb of the web app. The scenes behind the notes are OpenKeep's own drawings.
- **Type** uses Google Sans Text and Google Sans, served by Google Play's font provider the same way Keep gets them. Without Google Play, the app falls back to the open-source Google Sans. Product Sans, which Keep uses only for section titles, is not available to other apps.
- **Google services** such as Gemini are replaced by what your server offers, such as AI summaries from the provider its owner configures. These extras have sections of their own, named *OpenKeep extras*, and stay out of Keep's menus.

The [parity guide](docs/PARITY.md) lists every deliberate difference and what is still missing. The [parity report](docs/parity/V3-REPORT.md) has the measured difference of each screen, and the [parity matrix](docs/parity/MATRIX.md) tracks every feature.

## Install

You need an OpenKeep server reachable over HTTPS. To run your own, follow the [quick start](../../README.md#-quick-start) and create an account on the web first.

1. On **Android 8.0 or later**, download [`OpenKeep-Android.apk`](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk) from the [latest release](https://github.com/DanielFreitasDev/openkeep/releases/latest).
2. Open the file. If Android asks, allow installs from your browser or file manager, then turn that permission off again.
3. Enter the address you use for OpenKeep in the browser, such as `keep.example.com`, and sign in.

To update, install the new APK over the current one. Your notes and session stay in place. If Android rejects the signature, stop and check where the file came from.

<details>
<summary><b>Verify the download on a computer</b></summary>

Each release publishes a SHA-256 file next to the APK. Check both the digest and the signing certificate, using GNU Coreutils and the Android SDK Build Tools:

```sh
sha256sum --check OpenKeep-Android.apk.sha256
apksigner verify --verbose --print-certs OpenKeep-Android.apk
```

The certificate's SHA-256 fingerprint must match [`release-cert.sha256`](scripts/release-cert.sha256).

</details>

### Privacy and security

- The app talks only to the server you enter. Cleartext HTTP is limited to loopback, for local development.
- Passwords are never stored. The session token is sealed with AES-GCM under a key kept in the Android Keystore.
- Notes and attachments stay in the app's private storage, separated by server and account.

## Build from source

Requirements: **JDK 21**, **Android SDK Platform 37.1** and **Build Tools 37.0.0**. The Gradle wrapper pins Gradle 9.9.4 by SHA-256. The build uses the Android Gradle Plugin 9.5 with its built-in Kotlin, Material Components 1.14 for the screens Keep has, and Jetpack Compose from BOM 2026.12 for state and for what only OpenKeep has. It targets Android 16 (API 36) and runs on Android 8.0 (API 26) or later.

```sh
cd apps/android
./gradlew lintDebug testDebugUnitTest assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Debug builds install as `dev.openkeep.android.debug` and live next to a release build (`dev.openkeep.android`) and Keep itself. To try the app against a local server, forward its port and sign in at `http://127.0.0.1:18760`:

```sh
adb reverse tcp:18760 tcp:18760
```

Signed release builds, the AAB and recovery steps are covered in [release operations](docs/RELEASE.md). The [test guide](docs/TESTING.md) explains the unit tests, the instrumented suite against a disposable server and the visual comparison lab.

## Documentation

| Topic | Read |
|---|---|
| How the app is built | [Architecture](docs/ARCHITECTURE.md) · [API contract](docs/API.md) |
| Offline storage and recovery | [Offline guide](docs/OFFLINE.md) |
| Fidelity to Keep | [Parity guide](docs/PARITY.md) · [Parity report](docs/parity/V3-REPORT.md) · [Matrix](docs/parity/MATRIX.md) · [Icons](docs/parity/ICONS.md) · [Fonts](docs/parity/FONTS.md) |
| Tests and releases | [Testing](docs/TESTING.md) · [Release operations](docs/RELEASE.md) |
| What comes next | [Roadmap](docs/ROADMAP.md) · [Progress log](docs/PROGRESS.md) |

## Contributing

Issues and pull requests are welcome. Read the [contributing guide](../../CONTRIBUTING.md) first. A change to the interface should come with a side-by-side comparison against Keep on the same emulator, as described in the [parity guide](docs/PARITY.md).

## License

[MIT](../../LICENSE), like the rest of OpenKeep.
