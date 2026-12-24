---
name: Keep orders a note's pictures by a sort value before their dates
description: Pictures added on the web go to the end of the note; the ones without a sort value, as the Android app seems to make them, come newest first
type: project
category: gotcha
date: 2026-12-22
---
OpenKeep shows a note's pictures oldest first, which is what Keep's web shows for pictures added on the web, in the order they were picked.

**Problem/Context:** Keep sorts a note's children by a sort value, highest first, and only then by creation time, newest first. Its web app gives each new picture a value below all the others, so it goes last. A note whose pictures have no such value shows the newest first; that is presumably what Keep's Android app makes (inferred from the script, not observed on a phone).
**How to apply:** do not "fix" the order from a capture of a note made on a phone. An import has no sort value to go by.
**Evidence:** comparator and insertion rule read in Keep's script; notes of two to eight pictures made on the web keep the picked order (2026-12-22).
