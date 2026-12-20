#!/usr/bin/env bash
# Build from source. Keep secrets off Gradle's command line and environment.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/.."
version=${1:?Supply the release version}
code=$("$here/version-code.sh" "$version")
tools="${ANDROID_HOME:?}/build-tools/36.0.0"
keys=${OPENKEEP_SIGNING_DIR:-"$HOME/.config/openkeep-android"}
out="$here/../../../dist-release"
mkdir -p "$out"
tmp=$(mktemp -d "$out/staging.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
apk="$tmp/OpenKeep-Android.apk"
aab="$tmp/OpenKeep-Android.aab"
store="$keys/release.p12"
password="$keys/password"
test -s "$store" && test -s "$password" || { echo 'Missing signing material' >&2; exit 1; }
digest=$(keytool -exportcert -keystore "$store" -storepass:file "$password" -alias openkeep | sha256sum)
[[ ${digest%% *} == "$(<"$here/release-cert.sha256")" ]] || { echo 'Incorrect signing key' >&2; exit 1; }

env -u GITHUB_TOKEN -u GH_TOKEN ./gradlew --no-daemon \
  -PreleaseVersion="$version" -PreleaseCode="$code" :app:assembleRelease :app:bundleRelease
"$tools/zipalign" -P 16 4 app/build/outputs/apk/release/app-release-unsigned.apk "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$store" --ks-key-alias openkeep --ks-pass "file:$password" \
  --v4-signing-enabled false --out "$apk" "$tmp/aligned.apk"
jarsigner -keystore "$store" -storepass:file "$password" -signedjar "$aab" \
  app/build/outputs/bundle/release/app-release.aab openkeep
jarsigner -verify -strict -keystore "$store" -storepass:file "$password" "$aab" openkeep

(cd "$tmp" && sha256sum OpenKeep-Android.apk > OpenKeep-Android.apk.sha256)
"$here/verify-apk.sh" "$version" "$tmp"
mv "$apk" "$apk.sha256" "$aab" "$out/"
