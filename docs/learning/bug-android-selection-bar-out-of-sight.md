---
name: The bar for chosen notes was out of sight once the list had been scrolled
description: Material's app bar moves its content only while the content may scroll, so whoever takes the scroll flags away before the bar is back leaves it displaced and clipped; a hidden child with flags decides whether the bar stays dark
type: project
category: bug
date: 2026-12-25
---
Bring the bar back first (`setExpanded(true, false)`, then a layout) and take the scroll flags away after that. `BoardPane.steer` does it in this order.

**Problem/Context:** in the archive, the trash, the reminders and the notes of a label, scrolling down hides the bar. A long touch on a card then has to show the bar with the buttons for the chosen note. It stayed empty, with the buttons above the screen. Version 1.63.0 was published like that.
**Cause:** with `layout_scrollEffect="compress"` the library moves and clips the content of the bar by itself, but only during a layout in which that content has `SCROLL_FLAG_SCROLL`. The code set `SCROLL_FLAG_NO_SCROLL` in the same go as it brought the bar back, so nothing moved the content home.
**What Keep does:** it brings the bar back and changes the flags in a message posted after that.

**Three more things about this bar, read from the library's code in Keep:**

- A child that is `GONE` but has scroll flags still counts when the library decides whether the bar is lifted. Keep has one. It is why its bar stays dark after it has gone away and come back during a search.
- `liftOnScroll` off freezes the color of the bar, and `setLiftableOverrideEnabled` takes it over. Keep uses the first on the board and the second in the sections.
- A `StaggeredGridLayoutManager` keeps the start lines of its columns when its list is emptied and filled again. Set the adapter anew where Keep starts a list from its top.

**Evidence:** replayed on the APK of 1.63.0; `BoardTest.whoeverChoosesANoteHasTheButtonsForItInSight` and `BoardTest.aSearchBeginsAndEndsAtTheTopOfItsNotes` fail without the fix.
