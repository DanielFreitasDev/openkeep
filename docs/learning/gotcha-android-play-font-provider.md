---
name: The Play services font provider serves Keep's Google Sans to any app, one certificate per set
description: FontRequest with all Play services certificates in one set fails with WRONG_CERTIFICATES; pass each as its own set. Product Sans is not served.
type: project
category: gotcha
date: 2026-12-22
---
Google Keep draws with Google Sans Text and Google Sans fetched from the Play services font provider; OpenKeep can request the same families and get the same files.

**Problem/Context:** the fonts are proprietary and cannot be bundled. A `FontRequest` whose certificate list held the provider's whole signing lineage in one inner list returned status 1 (wrong certificates) on an API 35 Google APIs emulator, because the provider presents only one of its certificates.

**Fix:** `res/values/font_certs.xml` lists the release key, the emulator key and the 2020 rotation as three separate sets; `Fonts.kt` requests `name=Google Sans Text&weight=…` and opens the returned descriptors for the current run only (no copy). `Product Sans` returns "not found": it ships only inside the Keep APK.

**How to apply:** use `KeepFonts`/`keepStyle` for text; keep the OFL Google Sans as the fallback for devices without Play services. Lab probe: `PaletteDump#probeFontProvider` with `-e palette true`.

**Evidence:** probe log 2026-12-22 (status 1 with one set, status 0 with separate sets); the Keep process maps `Google_Sans_Text-400-100_0-0_0.ttf` from Play services' font cache.
