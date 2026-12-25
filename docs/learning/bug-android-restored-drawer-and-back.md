---
name: Back left the app when the device had been turned with the drawer open
description: DrawerLayout restores an open drawer without telling its listeners; ask it after the restore, and run the tests on the oldest Android too
type: project
category: bug
date: 2026-12-25
---
`DrawerLayout.onRestoreInstanceState` opens the drawer before the first layout. The library then only sets the state, and `onDrawerOpened` is not called.

**Problem/Context:** on Android 8 to 12, whoever turned the device with the drawer open and pressed Back left the app. The app took "is the drawer open" from that callback, so its `BackHandler` was off. From Android 13 on nobody notices: the library registers a back callback of its own with the system there.

**Fix:** after `super.onRestoreInstanceState`, take the state from `isDrawerOpen(drawer)`.

**How to apply:** do not trust a listener for the state that a view restores by itself. Run the instrumented tests on API 26 as well: on API 35 the same test passes without the fix.

**Evidence:** `WorkspaceTest.turningTheDeviceKeepsTheDrawerOpenUnlessTheNoteIsBeside` on API 26.
