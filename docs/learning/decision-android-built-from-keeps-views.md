---
name: The Android screens are made of the classes Keep's are made of
description: Views, Material Components and Glide for every screen Keep has; Compose only holds state and draws OpenKeep's own screens
type: project
category: decision
date: 2026-12-23
---
Keep for Android is a View app. OpenKeep's first versions drew the same screens with Compose and matched them by measuring, which never ended: text came out a pixel off, shadows and ripples differed, and lists, dialogs and sheets moved in their own way.

**Decision:** what exists in Keep is built from the same classes (`RecyclerView`, `CoordinatorLayout`, `DrawerLayout`, `FlexboxLayout`, Material Components, AppCompat, Glide), with the values of Keep's own resources. Compose keeps the state and draws what Keep lacks, such as signing in. The maintainer asked for this: "the same tools, the same libraries".

**Consequences:** the theme lives in XML as well (`board_theme.xml`), and `ThemeTest` keeps both in step. Layouts have to name AppCompat and Material classes in full where Keep's inflater would replace them, because `BoardFactory` does that only for the classes it knows. Google's ink engine is native code that is not ours to use, so the drawing editor is a port of the Web's.

**How to apply:** before measuring a difference, look up which class and style Keep uses there and use the same one. Measure what is left.

**Evidence:** the share form differs from Keep's in 0 pixels but for the text and icons that are OpenKeep's own (13 states, light and dark, 2026-12-23).
