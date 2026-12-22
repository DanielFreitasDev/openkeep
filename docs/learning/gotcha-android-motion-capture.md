---
name: Record Android motion at a 10x animator scale on a software-rendered emulator
description: screenrecord on swiftshader keeps two or three frames of a 450 ms transition; scale the animators 10x, record, divide times by 10
type: project
category: gotcha
date: 2026-12-22
---
Frame-by-frame comparison of transitions needs enough frames, and the software-rendered emulator does not produce them at real speed.

**Problem/Context:** recording Keep opening a note at normal speed captured only two frames after the tap, so duration and curve could not be measured.

**Fix:** `adb shell settings put global animator_duration_scale 10` (and the transition and window scales), record with `screenrecord`, compute per-frame progress toward the last frame (lab `bin/motion.py`), divide times by 10, then restore the scales to 1. Compose and View animations both honor the scale.

**How to apply:** compare progress milestones (25/50/75/90 %), not raw durations alone; a container transform shows negative progress (frames unlike both ends) on both sides.

**Evidence:** Keep open ≈ 450 ms (50 % at 226 ms, 90 % at 403 ms) and close ≈ 320 ms to 90 %, measured 2026-12-22; OpenKeep tuned to 500/400 ms with matching milestones.
