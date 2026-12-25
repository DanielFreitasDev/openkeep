---
name: Decompiled Keep contains code it no longer runs
description: the rules for lists typed in a text were ported from an old implementation that nothing calls; measure the behavior before porting what the code says
type: project
category: gotcha
date: 2026-12-24
---
**Problem/Context:** Keep's APK has two implementations of lists that go on by themselves. The first one found was read, ported and tested, and was wrong: Keep runs the other. Leading spaces, two dashes and "0." behaved differently in 45 typed cases.

**How to apply:**

- Find out who calls a class before believing it, and whether a remote flag decides.
- Type the cases into Keep and note the result. Only then read the code, to find the cases that nobody would think of.
- One run says nothing about a race. Whether the keyboard stays when the device turns looked like "no" once and was "yes" fourteen times; what had been written after the first run had to go.
- jadx can turn conditions around. Where it matters, read the bytecode with `dexdump -d`.
- On an emulator whose image has `ro.debuggable=1`, `am profile start com.google.android.keep FILE`, the gesture and `am profile stop com.google.android.keep` write down every method that ran. That names the class behind a behavior in minutes.

**Evidence:** `EditorTest.onlyASignWithRoomAfterItMakesAList` and its neighbors hold what was measured on Keep 5.26.
