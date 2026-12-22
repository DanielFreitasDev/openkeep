# Reference study and Android coverage

**V3 (2026-12-22):** the client was rebuilt against the running reference on one emulator
with mirrored notes. Results per screen, method, motion and the remaining differences are
in the [V3 validation report](parity/V3-REPORT.md), with the [icon](parity/ICONS.md) and
[font](parity/FONTS.md) inventories. The paragraphs below describe the V2 study.

[V2 coverage](parity/MATRIX.md) describes functionality and evidence. [Machine-readable inventory](parity/inventory.json) includes scope, source, observations, validation and remaining work for each tracked item. The 226 entries include 85 implemented, 109 partial and 32 not started. Validation is tracked independently. An implemented entry identifies code in the client. Full validation requires the matching behavior to be exercised. Manifest declarations can include gated or device-specific features. They need runtime confirmation before they can be characterized.

The native client uses its own notebook artwork, green palette, title bar, cards and editor toolbar. Record visual differences to document the identity of this client and find usability regressions across display configurations. The launcher foreground, system splash, monochrome mask and notification icon have separate roles. The OpenKeep Web product keeps its existing assets.

## Inputs and tools

The original export of Google Keep 5.26.501.02.90 (220688024) includes the base and configuration APKs for ARM64, Portuguese and xxhdpi. All four passed the exporter SHA-256 checks after the study. The base declares minimum SDK 32 and target 37. English uses base resources. The separate Spanish split is absent. The reference Android locale can be set to es-ES, but this export can fall back to English. OpenKeep ships its own en-US, pt-BR and Spanish strings.

|Tool|Evidence and scope|
|---|---|
|REA MCP|Called the binary and package tools. Package decoding reported the absent JADX path. The byte entropy tool read and verified every split.|
|REA CLI 7.2 with JADX MCP 0.8|Decoded manifests, explored package and class structure and identified browse widget behavior. Evidence IDs are in the matrix.|
|Apktool 2.12.1 and AAPT2|Decoded split resources and resource tables, styles, themes, sizes, text and menu actions.|
|APK Analyzer|Read the defined DEX package list and compiled application manifest. The four original MCP evidence records are saved as rea-mcp-bundle.json in the lab.|
|ADB, UI Automator and emulator|Installed the unmodified splits together. Examined startup, account gate, resolutions, theme changes and locale options. Exercised the native client's own flows.|
|ImageMagick 7|Calculated absolute RGB differences for whole frames, including the status bar and navigation bar.|

The base has four DEX files, 21,559 classes, 483 default layout XML files, nine menu resources, 41 animations, 34 animators and two transition files. The density split contains 183 PNGs, including 30 nine-patches, plus one WebP. The ARM64 split carries four shared libraries. Portuguese includes general and Portugal-specific strings. The reference includes a Product Sans asset and provider resources for Google Sans, Text and Display. The per-component font assignment is unresolved. OpenKeep uses Android system typefaces. Representative static dimensions include an 8 dp card margin, 16 dp card padding, 1 dp normal and 3 dp selected outlines, 8 dp drag elevation and 24 sp editor title. These values describe the analyzed reference resources. Runtime overrides remain possible.

## Captures

Raw artifacts live in `~/.local/share/openkeep-android-lab`. Preserve the captures, paired difference images, recorded device configuration and all counts in that directory. No original assets belong in the source tree or product gallery.

- `burst/` contains seven frames of each startup along with app locale and device configuration. `comparison.jpg` summarizes frame 1 of each startup. This is a superseded build from early visual exploration. All comparisons are full-frame with no masks. Differences include the Google Workspace mark, slight per-frame scale changes and system bars. A 120-pixel result in `splash-v3/` compared almost empty transition frames and is unsuitable as evidence of similarity.
- `controlled/` contains 18 exploratory combinations, including a 1440 × 3120 profile at 560 dpi and 1.15 font scale, and a 720 × 1600 profile at 320 dpi and 1.3 font scale. The larger profile approximates S24 Ultra geometry without Samsung One UI. Some cases caught the launcher or account activity. Read the screenshots and configuration together before interpreting counts. One rotated run was rejected for unequal dimensions.
- The reference moves to a Google account check before showing notes. The original app was installed in a disposable API 35 emulator. An authenticated original board and editor still need a Google test account.

Use the same resolution and density, both app locales, theme and font scale to compare comparable screens. Capture at the same point in the transition. For complete-screen evidence use `scripts/compare-screens.sh ORIGINAL CANDIDATE LAB_DIRECTORY`. It rejects unequal frame dimensions and compares every pixel without tolerance. Report intentional differences separately from timing, bars and account-dependent content.

### Signed 1.58.0 startup

The screenshots were captured before the quick-entry checklist fix. That fix changed shortcut intent handling only. Each pair uses frame 1 from both launches, inspected to confirm that both show their splash artwork. The exact pixel count includes system bars and transition borders. The intentional colors dominate the metric. Light backgrounds are #FFFFFF and #F0F1E8. Dark backgrounds are #131314 and #182220. The brighter note card colors in later frames are synthetic lab attachments. Those later board frames have no original counterpart.

|Profile|Locale|Theme|Different pixels|Total pixels|Percent|
|---|---|---|---:|---:|---:|
|1080 × 2400|pt-BR|Light|2592000|2592000|100.000000%|
|1080 × 2400|pt-BR|Dark|2589907|2592000|99.919252%|
|1080 × 2400|en-US|Light|2592000|2592000|100.000000%|
|1080 × 2400|en-US|Dark|2590024|2592000|99.923765%|
|1080 × 2400|es-ES|Light|2592000|2592000|100.000000%|
|1080 × 2400|es-ES|Dark|2589907|2592000|99.919252%|
|1440 × 3120|pt-BR|Light|4492800|4492800|100.000000%|
|1440 × 3120|pt-BR|Dark|4487216|4492800|99.875712%|
|1440 × 3120|en-US|Light|4492800|4492800|100.000000%|
|1440 × 3120|en-US|Dark|4487216|4492800|99.875712%|
|1440 × 3120|es-ES|Light|4492800|4492800|100.000000%|
|1440 × 3120|es-ES|Dark|4487216|4492800|99.875712%|

The `signed-native/` subdirectories hold the source frames, differences and device configuration. `signed-comparisons.jpg` contains reduced previews. The signed editor also rendered in pt-BR at 1600 × 720 landscape, 320 dpi and 1.3 font scale (`native-landscape.png`). That capture verifies the layout of one editor state.

## Gaps

- The original has separate providers for a collection, a single note and quick actions. OpenKeep provides one configurable widget. The collection, single checklist and quick creation actions worked on the API 35 emulator. Verify resizing, scheduling and launcher behavior on a physical device.
- Google-only integrations and restricted lock-screen entry points require applicability review. OpenKeep email and password login is available. An official browser-based OAuth hand-off for OAuth-only OpenKeep accounts needs a mobile session contract.
- The editor preserves basic HTML, checklists and vector drawings. Complex rich text round trips, selection gestures, full-scale drawing, audio permissions and accessibility need more device coverage. Preview hiding is local to the device.
- Concurrent checklist edits can be reviewed and preserved in separate notes. Other 409 cases retain the draft and need individual recovery workflows. See [offline recovery](OFFLINE.md).
- The reminders UI supports one-shot and common recurring schedules. Device notifications use inexact background work. Delivery when the server advances a recurrence or an account is inactive needs broader coverage.
