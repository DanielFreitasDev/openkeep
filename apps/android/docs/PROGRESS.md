# Android progress

## RESUME HERE

Worktree android/v2 from 0fa03ca (v1.57.2). Android stays in apps/android of the original repository. Do not modify Web V6 control files. Review git log -- apps/android for checkpoint IDs.

- Verified all four input digests against the export using REA MCP. Decoded with Apktool 2.12.1, REA CLI 7.2 + JADX MCP 0.8 and AAPT2. The running MCP process lacked the JADX environment variable.
- Lab outside Git at ~/.local/share/openkeep-android-lab, SDK ~/Android/Sdk, Temurin 21 via mise, API 35 AVD OpenKeep35 at emulator-5572. Backend synthetic clone at localhost:18760 via adb reverse tcp:18760 tcp:18760.
- Keep installed with adb install-multiple, initial account picker and Play services ANR. No personal accounts. No visual equivalence claimed.
- Next validate the native data layer against the isolated server, capture screens, test signed upgrades and check release automation before any push.

Checkpoint after 372b3f9. Login against loopback and initial board confirmed on emulator-5572. The browser suite against the isolated release snapshot passed 416 tests (server/e2e-complete.log). EditorTest caught heading spans extending through later paragraphs. Fixed insertion affinity while decoding markup and verified 3/3 tests. Android release automation implemented through 6a4ee2b, test signing and version simulation only. No production writes. Google account login interrupted access to the reference board.
