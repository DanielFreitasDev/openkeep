---
name: Record Android motion at a 10x animator scale on a software-rendered emulator
description: screenrecord on swiftshader keeps two or three frames of a 450 ms transition; scale the animators 10x, record, divide times by 10
type: project
category: gotcha
date: 2026-12-22
updated: 2026-12-23
---
Frame-by-frame comparison of transitions needs enough frames, and the software-rendered emulator does not produce them at real speed.

**Problem/Context:** recording Keep opening a note at normal speed captured only two frames after the tap, so duration and curve could not be measured.

**Fix:** `adb shell settings put global animator_duration_scale 10` (and the transition and window scales), record with `screenrecord`, compute per-frame progress toward the last frame (lab `bin/motion.py`), divide times by 10, then restore the scales to 1. Compose and View animations both honor the scale.

**Update 2026-12-22:** the system scale is unreliable on this emulator: OpenKeep and Keep each picked it up only in some runs, and the device's `screenrecord` stopped emitting frames mid-animation. Slow OpenKeep from inside instead, with the debug-only launch extra `--ef motionScale 10` (a window recomposer with a fixed `MotionDurationScale`), slow Keep with the system scales and a fresh process, and record with `adb emu screenrecord start --fps 60`, which samples on the host at a steady rate. Reject any run whose curve passes 0.8 within its first 10 ms.

**How to apply:** compare progress milestones (25/50/75/90 %), not raw durations alone; a container transform shows negative progress (frames unlike both ends) on both sides.

**Evidence:** Keep open ≈ 450 ms (50 % at 226 ms, 90 % at 403 ms) and close ≈ 320 ms to 90 %, measured 2026-12-22; OpenKeep tuned to 500/400 ms with matching milestones.

**Correction 2026-12-23:** a curve measured this way can still be wrong. The timing of a checked list item in v1.61.0 (35 ms of waiting, 640 ms of gliding) came from slowed recordings. Keep's code says 250 ms, decelerating, without a wait: the item gets a new key when it is checked, so its old row fades where it is and a new one appears in the other section. Read the animator in the decompiled app first and use recordings to confirm it. Some motion does not follow the system's scales at all: `postOnAnimationDelayed`, scrollers, `res/anim` and `TransitionDrawable`.
