# Android validation

Use disposable data only. Keep captures, APK inputs, the server database and test credentials outside the checkout. This run used an isolated copy of the Fastify server and Vite production build on loopback port 18760, a separate PostgreSQL 18 database and separate file storage. No production notes were used. The root README media script covers Web capture and the cross-device checklist demo.

## Reproduce

1. Use a clean API 35 Google APIs x86_64 AVD with ARM translation. Set ANDROID_SERIAL to its emulator serial. Run the Web server and Web app at the same loopback origin. Use the API's own email sign-up flow to create two synthetic users. Lab tests require the first email to be lab1@example.com. Use a fresh database for each independent lab.
2. In a private directory outside Git, place account1.json and account2.json with email and password fields for those users. Generate sample.m4a there using the command below. Never put those values into instrumentation arguments, the shell history or CI output.
3. Run the lab script from this module. It installs the debug app and instrumented tests. It stages fixture inputs inside the app sandbox then removes those inputs. The accounts, notes and uploads remain in the lab for inspection. Do not point the lab at a personal account.
4. Inspect instrumentation.log for failures and ignored tests. Without the lab argument the API tests are skipped. A normal CI build only compiles instrumentation. No automatic test retries are enabled.
5. For a signed upgrade test use the procedure in [RELEASE.md](RELEASE.md). Run the earlier build, confirm login, close the process and remove the loopback forwarding. Cold-start the app offline, create a note, and check through the API that it is absent. Force stop and install the higher code with adb install -r. Confirm the local note before restoring forwarding. Verify just one matching UUID through the browser.

```sh
ffmpeg -f lavfi -i 'sine=frequency=440:duration=1' -c:a aac "$LAB/sample.m4a"
./gradlew --no-daemon lintDebug lintRelease testDebugUnitTest assembleDebug assembleDebugAndroidTest
scripts/test-lab.sh "$LAB"
```

## Results and limits

|Check|Observed|
|---|---|
|Kotlin unit tests|3 passed. Web UTF-16 fingerprint vectors, changed fields and origin restrictions.|
|Lint|Debug and release passed with 0 errors, 44 warnings and 2 hints each. Reports are under app/build/reports. Warnings include deprecations and dependency suggestions.|
|Instrumented tests|9 passed, none ignored in the lab run. Includes Compose search, long press and selection semantics, HTML spans, draft undo, drawing hit tests, v1→v2 migration, stale acknowledgements, session revocation, account isolation, API round trips, checklist conflict review data, recurring reminders, snooze and upload/cache.|
|Web workspace|pnpm check, pnpm test (3,029 tests) and pnpm build passed in the Android worktree. The unchanged Web release snapshot passed all 416 Playwright tests in an isolated run. An earlier interrupted process stopped after six.|
|Parity tools|44 Web verifier tests passed. Web parity:verify passed. Those figures do not establish Android coverage.|
|Publication|4 release script tests passed. A disposable local Git remote produced a common version and tag. No public release or deployment verified.|
|Dependency audit|pnpm audit --prod --audit-level high found 10 moderate findings. No dependency changes made to Web.|
|Accessibility|Compose test covers labeled controls, selected state and actions. A manual TalkBack gesture brought accessibility focus to the account control. Speech, switch control and complete traversal still need validation.|
|Widget|Added the widget via the launcher, opened an existing checklist and configured the widget to display that one note. Quick list creation opened the text editor before the intent fix. Repeating the action after the fix opened the checklist editor. Raw widget captures are in the lab.|
|Performance|The final candidate on API 35 with software rendering measured 495 ms cold launch, 56,614 KiB PSS and 6 janky frames out of 9. Frame counts and memory here are emulator samples. Physical-device performance and a battery discharge cycle remain unverified.|
|Visual|See [PARITY.md](PARITY.md). The reference runtime reached the account gate. The native app uses an original interface.|

## Sync evidence

Raw evidence is private at ~/.local/share/openkeep-android-lab. Logs listed below describe specific runs. Rebuilding later can change hashes.

- Browser → Android. Browser visit was created via Playwright, then appeared in browser-visit.png. The Web client checked Lemons on Saturday market. The Android before/after screenshots in server/media show it moved to the completed block. The public gallery uses the same synthetic notes on both clients.
- Android → Web. With loopback disconnected and the process cold, OfflineVisit did not exist in the server response. It survived force stop and emulator reboot in afterreboot.png. On reconnection peer.cjs verified exactly one card and server row. The browser renamed it BrowserReturn. The same UUID was visible in the browser and browser-return.png shows the changed Android card.
- WebSocket. A browser-created SocketDelivery appeared in ws.png within the foreground polling interval. The test does not isolate every event type or reconnection ordering.
- API. SyncTest exercises an interrupted create acknowledgement, edit after restart, concurrent title changes, color, background, archive, reminder, restore, invitation and removal, checklist changes and three attachment types. It verifies both words in the merge, not the exact punctuation of all possible merges.
- Notification. A synthetic note scheduled via the REST API delivered a reminder in the API 35 emulator after the Android user granted notification access. Tapping the notification opened the expected note. Evidence includes notification-lab.log, notification-delivery.txt, native-notification.png and native-notification-note.png.
- Session. The first expanded run hit HTTP 429 on repeated lab authentication. Reusing a verified synthetic session removed redundant requests. The test explicitly revokes a session, requires 401, checks the other user cannot see the queued draft, then signs in again and verifies it reaches the server. Natural session expiry, multi-factor login and third-party providers need separate coverage.
- Signed update. Installed 1.57.2 (1057003) on a fresh AVD, signed in and created SignedUpgrade offline. The server query returned zero. Installed the signed 1.58.0 candidate (1058001) with adb install -r. The note was visible before reconnection and arrived once in the browser and API after reconnection. Repeated after the widget fix with ReleaseWidgetUpgrade on a fresh AVD. It remained visible offline and synced once after reconnecting. The final artifact evidence is widget-upgrade-before.png, widget-upgrade-absent.txt, widget-upgrade-offline.png and widget-verified.log.
- Offline boundary. Removing an adb reverse rule does not necessarily close a pooled connection. In the first attempt FromAndroid reached the server. The verified case cold-started after removal and checked remote absence before reconnection.
- Limitations. Remaining work includes authenticating with an owner-authorized production test account, long outages, other 409 recovery, collaborative media races, repeated power loss, physical microphone and camera checks, widget interaction, notification delivery, memory pressure and battery measurement.
