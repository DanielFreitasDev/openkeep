---
name: A touch listener that swipes a card must cancel the card's own touch
description: a quick swipe on a slow device also counted as a tap and opened the link or the note; send ACTION_CANCEL when the swipe begins
type: project
category: bug
date: 2026-12-23
---
A `View.OnTouchListener` that answers `false` until it recognizes a swipe lets the view see `ACTION_DOWN`, so the view waits for the end of a tap.

**Problem/Context:** with few move events between down and up, the view still held its pressed state when the finger lifted. Swiping a link preview away also opened the page in the browser.

**Fix:** `Swipe` hands the card an `ACTION_CANCEL` the moment it takes over. Flags such as "clickable for now" are not needed then.

**How to apply:** use `Swipe` for anything that leaves with a swipe. Test gestures with very few events, because slow devices send exactly those.

**Evidence:** `LinksTest` caught it on a loaded emulator; `BoardTest.aSwipeThatStopsShortIsNoTap` sends three events.
