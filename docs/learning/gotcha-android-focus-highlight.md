---
name: A gray veil over the board is Android's focus highlight, and Keep has it too
description: after a real key event the framework paints a gray layer over any focused view that has no highlight of its own; replay on Keep before calling a difference a defect
type: feedback
category: gotcha
date: 2026-12-24
---
The board turned a shade darker after a note was closed. It looked like a defect of the published version, and a fix was already announced.

**Cause:** the board's `DrawerLayout` can be focused in touch mode. When it takes the focus after a real key event (a hardware keyboard, or `adb shell input text`), the framework covers it with its default focus highlight. The on-screen keyboard and the back gesture do not cause it. **Keep does exactly the same.**

**How to apply:** play the same keys and touches on Keep before a difference is called a defect. Look for the highlight first when a whole screen is off by the same few levels.

**Evidence:** both apps, same steps, same gray, on 2026-12-24.
