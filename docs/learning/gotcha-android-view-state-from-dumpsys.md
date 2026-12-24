---
name: Read Keep's views from dumpsys instead of guessing from pictures
description: dumpsys activity PACKAGE/ACTIVITY lists every view of Keep with bounds and state (pressed, selected, focused); truer than captures under load
type: project
category: gotcha
date: 2026-12-23
---
`adb shell dumpsys activity com.google.android.keep/.activities.BrowseActivity` prints the whole view tree of a running app, also of a release build. Each line has the class, the id, the bounds in the parent and flags such as `V.E...C. ..SP....` (selected, pressed) or `F` (focused).

**Problem/Context:** a selected card turned gray in Keep after some changes and not after others. Captures of a loaded emulator took two seconds each and could not tell a pressed view from a color.

**How to apply:** compare the class names, bounds and flags of both apps first and look at pixels last. `uiautomator dump` shows only what accessibility sees, only the focused app in a split screen, and nothing while an animation runs. When code and measurement disagree, read the bytecode with `dexdump -d`: jadx showed several conditions the wrong way round.

**Evidence:** the rule in `NoteHolder.isRetimed` (only a new time leaves the card plain) was read from the flags of both apps and confirmed by `BoardTest`.
