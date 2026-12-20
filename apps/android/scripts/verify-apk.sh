#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
version=${1:?Supply the expected release version}
code=$("$here/version-code.sh" "$version")
cd "${2:-$here/../../../dist-release}"
tools="${ANDROID_HOME:?}/build-tools/36.0.0"
apk=OpenKeep-Android.apk
[[ $(<"$apk.sha256") == "$(sha256sum "$apk")" ]]
"$tools/zipalign" -c -P 16 4 "$apk"
certificates=$("$tools/apksigner" verify --verbose --print-certs "$apk")
digest=$(sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: //p' <<< "$certificates")
[[ $digest == "$(<"$here/release-cert.sha256")" ]]
badging=$("$tools/aapt2" dump badging "$apk")
[[ $badging == "package: name='dev.openkeep.android' versionCode='$code' versionName='$version' "* ]]
if grep -q '^application-debuggable' <<< "$badging"; then
  echo 'Refusing to publish a debuggable APK' >&2
  exit 1
fi
echo "Verified OpenKeep Android $version ($code), certificate SHA-256 $digest"
