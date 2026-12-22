---
name: Moving Android to material3 1.5 has five traps
description: AGP 9.1+ and compile SDK 37.1, renamed scaleToBounds, LocalResources lint, SwipeToDismissBox currentValue mid-fling, apksigner 37's new signer line
type: project
category: gotcha
date: 2026-12-22
---
Keep 5.26's create button is Material 3's expressive FAB menu, which ships in material3 1.5 (Compose BOM 2026.12). The upgrade from BOM 2025.06 / AGP 8.11 broke five things.

**Problem/Context and fixes:**

1. **Toolchain floor.** material3 1.5 and Compose 1.13 refuse to build below AGP 9.1 and need compile SDK **37.1** (`compileSdk { version = release(37) { minorApiLevel = 1 } }`; `platforms;android-37.1`, not 37.0). AGP 9 has built-in Kotlin: drop `org.jetbrains.kotlin.android`, keep the Compose compiler plugin at AGP's Kotlin (2.2.10 for AGP 9.5.3). Gradle 9.9.4's wrapper checksum must come from `services.gradle.org/.../gradle-9.9.4-bin.zip.sha256`.
2. **`ResizeMode.ScaleToBounds(...)` became `ResizeMode.scaleToBounds(...)`.**
3. **New lint errors.** `LocalContextGetResourceValueCall` flags `context.getString` in composables, even inside click handlers: read `LocalResources.current`. `NonObservableLocale` flags `Locale.getDefault()`: use `LocalConfiguration.current.locales[0]`.
4. **SwipeToDismissBox.** `currentValue` now flips to the dismissed value mid-fling. Calling `archive` and `reset()` from `LaunchedEffect(state.currentValue)` raced the fling: the reset was cancelled and the card stayed off screen, over its neighbor, with gestures disabled (BoardTest's long press selected the wrong note). Use the new `onDismiss`, which fires after the card settles, then `snapTo(Settled)`.
5. **apksigner 37** prints `V3.0 Signer: certificate SHA-256 digest:` instead of `Signer #1 certificate SHA-256 digest:`, so `verify-apk.sh` found no digest and refused correct APKs. Accept both and require one unique digest.

**How to apply:** on the next Compose or AGP upgrade, run `lintDebug lintRelease`, the full lab suite and `distribute.sh` + `verify-apk.sh` before pushing; then install the signed candidate over the published APK.

**Evidence:** commits `ebf35b8` and `89adc6f`; lab suite 12 + 5 passing; signed 1.59.0 candidate verified (signer `af14…b656`) and installed over v1.58.0 with the session and an offline note intact.
