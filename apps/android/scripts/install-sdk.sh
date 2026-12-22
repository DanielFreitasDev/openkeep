#!/usr/bin/env bash
# Installs the Android platform and build tools the release needs. Uses the runner's
# sdkmanager when the image provides one, otherwise the official command-line tools,
# pinned by SHA-256. Exports ANDROID_HOME for later steps.
set -euo pipefail
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/android-sdk}}"
tool="$sdk/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x $tool ]]; then
  zip=$(mktemp)
  curl -fsSLo "$zip" https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip
  echo "7ec965280a073311c339e571cd5de778b9975026cfcbe79f2b1cdcb1e15317ee  $zip" | sha256sum -c -
  mkdir -p "$sdk/cmdline-tools"
  unzip -q "$zip" -d "$sdk/cmdline-tools"
  rm -rf "$sdk/cmdline-tools/latest"
  mv "$sdk/cmdline-tools/cmdline-tools" "$sdk/cmdline-tools/latest"
fi
yes | "$tool" --licenses > /dev/null || true
"$tool" "platforms;android-36" "build-tools;35.0.0" "build-tools;36.0.0" > /dev/null
if [[ -n ${GITHUB_ENV:-} ]]; then
  echo "ANDROID_HOME=$sdk" >> "$GITHUB_ENV"
  echo "$sdk/build-tools/36.0.0" >> "$GITHUB_PATH"
fi
