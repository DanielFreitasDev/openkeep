---
name: The Android backgrounds are scenes of our own, drawn to be written on
description: one vector per background with named colors by day and by night; large shapes keep to a range of brightness so that text over them stays legible
type: project
category: decision
date: 2026-12-24
---
**Decision:** each of Keep's nine backgrounds has a picture of our own (`res/drawable/scene_*.xml`). It covers the note, its card and its widget from the bottom end up, as Keep's pictures do. Nothing in them is traced from Google's.

**How they are made**
- One vector serves day and night: its colors are names in `values/scenes.xml` and `values-night/scenes.xml`. What only shows by night, such as stars, is transparent by day.
- The picture has no backdrop. The color of the note, which is Keep's, shows in between, so there is only one place for it.
- A small sample shows a part of the same picture (`Scenes.kt`), not a second file.
- What matters is in the last 45 % of the width, which is all an open note shows on a phone, and looks good cut down to the lowest sixth, which is all a card in one column shows.

**Text goes over all of it.** By day no large shape has a relative luminance much below 0.4, by night none much above 0.12. Only small things may leave that range. The first version looked fine by day but failed at night, where cream, paper and lit windows swallowed the letters. Look at a note full of text in both themes before you accept a color.

**Measured on 2026-12-24:** the share of a scene over which the text of a note stays below 3:1 is at most 0.5 % by day and 0.7 % by night. In Keep it reaches 8 % and 4 %.

**How to apply:** change colors in the two `scenes.xml`, shapes in the vector. `SceneTest` checks that every background has a picture and where it lies.
