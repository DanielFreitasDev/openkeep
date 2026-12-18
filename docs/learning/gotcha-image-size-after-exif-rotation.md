---
name: Measure images on the stored bytes, after rotation
description: Phone photos arrive landscape with an EXIF rotation flag and animated GIFs report stacked frames; record the size of what is stored
type: project
category: gotcha
date: 2026-12-18
---
Record an image's width and height from the bytes actually stored, after `sharp().rotate()`, never from the upload's metadata.

**Problem/Context:** a phone keeps its sensor still and writes "turn me a quarter" into EXIF: the pixels are landscape, the picture is portrait. The upload rotated the picture but stored the pre-rotation size, so cards reserved a wide box and squashed upright photos. An animated GIF reported its frames stacked into one tall strip.
**Why it matters:** any new image path (thumbnails, drawings, imports) that trusts the arriving metadata repeats the bug, and only real phone photos reveal it.
**How to apply:** measure after the re-encode (`storedSize(stored)`); for animated images use the size of one frame. The `width`/`height` attributes reserve space but must not outrank the picture that loads.
**Evidence:** commit b94d238 (2026-08-07), with tests in `apps/server/test/integration/attachments.test.ts` and `e2e/tests/media.spec.ts`. Comment above `storedSize` in `apps/server/src/modules/attachments/service.ts`.
