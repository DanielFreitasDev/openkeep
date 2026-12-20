#!/usr/bin/env bash
set -euo pipefail
lab=$(realpath "${1:?Supply an external directory with two synthetic accounts and sample.m4a}")
: "${ANDROID_SERIAL:?Select the disposable test emulator}"
[[ $ANDROID_SERIAL == emulator-* ]] || { echo "Use a dedicated emulator" >&2; exit 1; }
cd "$(dirname "$0")/.."
[[ $lab != "$(git rev-parse --show-toplevel)"* ]]
for file in account1.json account2.json sample.m4a; do test -s "$lab/$file"; done
adb reverse tcp:18760 tcp:18760
./gradlew --no-daemon assembleDebug assembleDebugAndroidTest testDebugUnitTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
function remove_lab_inputs() {
    adb shell run-as dev.openkeep.android.debug rm -f files/account1.json files/account2.json files/sample.m4a
}
trap remove_lab_inputs EXIT
adb shell run-as dev.openkeep.android.debug mkdir -p files
for file in account1.json account2.json sample.m4a; do
    adb shell -T "run-as dev.openkeep.android.debug sh -c 'umask 077; cat > files/$file'" < "$lab/$file"
done
adb shell am instrument -w -e lab true dev.openkeep.android.debug.test/androidx.test.runner.AndroidJUnitRunner | tee "$lab/instrumentation.log"
grep -Eq '^OK \([1-9][0-9]* tests?\)' "$lab/instrumentation.log"
