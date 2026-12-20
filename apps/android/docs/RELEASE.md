# Publishing Android with the Web app

## What triggers an installer

The existing `Release` workflow on `main` uses semantic-release. A conventional `feat(android)` triggers a minor release and `fix(android)` triggers a patch. Every release includes Android, even when only Web files changed. An ordinary docs-only push stops after planning. The existing CI workflow still drives the VPS deployment independently, using its tested push SHA. The release job never initiates a second VPS deployment.

1. CI builds debug and unsigned release packages, runs lint, unit tests and release tests, and compiles instrumented tests. PRs run without signing secrets. Connected device tests are separate.
2. The dry run determines the common version. The existing Docker jobs publish their multi-architecture image with that version. Android sources, caches, installers and local keys are excluded from the Docker build context.
3. The existing changelog, version, OpenAPI and Compose steps prepare the release. The local `scripts/android-release.mjs` prepare hook replaces the immediate Git push of the stock Git plugin. It commits the same tracked metadata locally and builds the installer **from that commit**. A failed Android build leaves the release commit local to the runner. The already published image and the separate VPS deployment can precede installer publication.
4. The hook checks the artifacts before pushing the version commit. Semantic-release tags that commit. Its GitHub plugin creates one draft and uploads `compose.yml`, `openapi.json`, `OpenKeep-Android.apk` and `OpenKeep-Android.apk.sha256` before publishing. The workflow checks out no other revision, downloads the published installer, verifies its identity and compares its bytes with the local build.
5. The signed AAB is a separate Actions artifact named `OpenKeep-<version>-bundle`. Save it privately before the repository's artifact retention period expires. Direct installation uses the APK.

The stable version name is the shared version without the tag's leading `v`. The integer version code is `1 + major × 1,000,000 + minor × 1,000 + patch`. For example, 1.58.0 maps to 1058001 and 1.58.1 to 1058002. Major is 0 through 2099 and minor and patch are 0 through 999. The release script rejects out-of-range values, leading zeros, prereleases and build suffixes. This repository publishes stable releases only. Introducing a prerelease channel requires an ordering plan before enabling it.

## Signing and owner recovery

Use Linux, Bash, GNU coreutils, JDK 21 and Android SDK platform 36 with Build Tools 35.0.0 and 36.0.0. Set `ANDROID_HOME` to the SDK directory. The distribution key is a PKCS12 file with alias `openkeep`. Its expected public certificate fingerprint is [release-cert.sha256](../scripts/release-cert.sha256). Losing the private key prevents in-place updates. No release command generates a key or falls back to the debug keystore.

Keep the encrypted keystore and its password recoverable independently. Maintain an offline copy on a second device. Use an owner-only directory outside the checkout for local signing. Its two files, `release.p12` and `password`, must be readable only by the owner. The default directory is `~/.config/openkeep-android`. To restore the **same** credentials in CI, restrict the `android-release` GitHub environment to the `main` branch, verify the certificate against an independently trusted copy, and run the following from the repository root without shell tracing.

```bash
export OPENKEEP_SIGNING_DIR="$HOME/.config/openkeep-android"
keytool -exportcert -alias openkeep -keystore "$OPENKEEP_SIGNING_DIR/release.p12" \
  -storepass:file "$OPENKEEP_SIGNING_DIR/password" | sha256sum
cat apps/android/scripts/release-cert.sha256
```

After comparing the fingerprints, restore the environment secrets through standard input.

```bash
base64 -w0 "$OPENKEEP_SIGNING_DIR/release.p12" | gh secret set ANDROID_KEYSTORE_BASE64 --env android-release
gh secret set ANDROID_STORE_PASSWORD --env android-release < "$OPENKEEP_SIGNING_DIR/password"
```

The job restores these files under the runner's temporary directory and removes them in an always-run step. Only the release job requests that environment. Review changes to trusted workflows, dependencies and build scripts before merging to main. Signing credentials cannot be recovered from GitHub Actions secrets.

## Build and verify locally

Run from a clean checkout of the version being tested. For a controlled upgrade rehearsal on a dedicated test device, use two consecutive versions and create a synthetic note after the first install. Confirm it survives the second install, including a cold launch offline. Never uninstall between builds. For a real published version, use its exact tagged commit and the published APK.

```bash
node --test scripts/android-release.test.mjs
apps/android/scripts/distribute.sh 1.58.0
adb -s "$TEST_DEVICE" install dist-release/OpenKeep-Android.apk
# Create a synthetic note before installing the update.
apps/android/scripts/distribute.sh 1.58.1
adb -s "$TEST_DEVICE" install -r dist-release/OpenKeep-Android.apk
```

The script produces the signed APK, SHA-256 file and signed AAB under ignored `dist-release/`. Verification checks package `dev.openkeep.android`, version name and code, non-debuggable status, ZIP alignment, digest and signer. The bundle passes strict JAR signature verification against the release key.

```bash
version=1.58.1
download=$(mktemp -d)
gh release download "v$version" --pattern 'OpenKeep-Android.apk*' --dir "$download"
apps/android/scripts/verify-apk.sh "$version" "$download"
adb -s "$TEST_DEVICE" install -r "$download/OpenKeep-Android.apk"
```

## Interrupted publication

Inspect the failed Release job and the state of main, its tag, GHCR image and GitHub draft. Wait for any active run to finish. Never force-push or move a released tag.

- Before the release commit reaches main, correct the underlying failure and rerun only the failed Release job if main has not advanced. The separate VPS workflow does not need a rerun.
- If a network failure occurs after the commit push and before tag creation, verify the exact `chore(release)` commit against the failed run, package version, signed files and published image. A maintainer must restore the missing common tag at that commit before running recovery. Never create a separate Android tag.
- With the common tag present, use a clean detached checkout at that tag. Download the failed job's original recovery artifact, or recover the exact signed APK and checksum from the failed run. A fresh build may have different bytes. Run the following with GitHub CLI authenticated for the intended repository, Node 24 and jq installed.

```bash
gh run download "$RUN_ID" --name "installer-recovery-$version" --dir dist-release
apps/android/scripts/recover.sh "$version"
```

The recovery script verifies local and remote tag identity and the signed installer. It reuses the draft or reconstructs a missing draft from the release commit's notes. It uploads only missing assets, checks server digests and publishes a draft only after all four files match. It leaves existing notes, other attachments, image and tag intact. A second run on a complete release only verifies the result. A digest conflict requires inspection and recovery of the original bytes. After recovery, run the published download checks above.
