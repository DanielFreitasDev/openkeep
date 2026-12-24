---
name: Keys reached the board under an open note
description: a covered view still takes the focus; block its descendants as Keep does, and mind that Compose clears the focus on Back
type: project
category: bug
date: 2026-12-24
---
**Problem/Context:** with a hardware keyboard, Tab and the arrows moved the focus to buttons and cards of the board while a note lay over them. On the screen nothing happened, so it took a look at the focus itself to notice.

**Fix:** `ViewGroup.reachable = false` for whatever lies under something else: `FOCUS_BLOCK_DESCENDANTS` for keys, `IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS` for screen readers. Keep does the same with its fragments.

**How to apply:**

- Compose clears the focus when it sees Back or Escape, before the app hears of the key. `hasFocus()` is false by then, so ask `isInTouchMode` too.
- A view cannot take the focus while one of its parents blocks its descendants. Open the way first, then ask for the focus.
- The first arrow key after a touch only ends touch mode. Letters do that and still arrive.
- `dumpsys activity PACKAGE/ACTIVITY` marks the view with the focus with an `F`.

**Evidence:** `BoardTest.theBoardIsOutOfReachUnderANote`; the focus after 21 keys is the same in both apps.
