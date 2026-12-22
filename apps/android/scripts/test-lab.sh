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
runner=dev.openkeep.android.debug.test/androidx.test.runner.AndroidJUnitRunner
# The API allows 10 sign-ins a minute per address and SyncTest signs in repeatedly, so it
# runs in its own window after the rest of the suite.
adb shell am instrument -w -e lab true -e notClass dev.openkeep.android.SyncTest "$runner" | tee "$lab/instrumentation.log"
grep -Eq '^OK \([1-9][0-9]* tests?\)' "$lab/instrumentation.log"
sleep 65
adb shell am instrument -w -e lab true -e class dev.openkeep.android.SyncTest "$runner" | tee -a "$lab/instrumentation.log"
test "$(grep -Ec '^OK \([1-9][0-9]* tests?\)' "$lab/instrumentation.log")" -eq 2
