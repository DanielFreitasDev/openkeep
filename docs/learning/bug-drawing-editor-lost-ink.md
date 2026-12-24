---
name: Six ways the drawing editor lost ink
description: A page saved before its strokes had loaded, ink answered from the service worker cache, an interrupted gesture, a photo that failed to load, a closed tab and an upload removed half-way
type: project
category: bug
date: 2026-12-23
---
A screen that saves when it is left must know what it has loaded, and what it saves must not depend on the connection.

**Problem/Context:** all found while measuring Keep's drawing pages, all present in the published version:
- Back or Escape before a saved drawing's strokes had arrived uploaded an empty page over it.
- The service worker keeps every `GET /api/attachments/…` for 30 days. The strokes' address had no version, so an old drawing opened and was saved over the newer one.
- A second finger in the middle of an eraser stroke cancelled the stroke but kept what it had erased, with nothing for Undo.
- A photo that failed to load left the editor drawing on blank paper, and the save replaced the picture without the photo.
- Without a connection Back waited forever on the upload, and closing the tab lost the drawing.
- A picture removed while it was still being uploaded came back when the upload finished.
**How to apply:** save only pages whose strokes are known to be loaded; give any attachment address whose answer can change a version (`?v=<updatedAt>`); a gesture that is abandoned gives back what it already did (`abandonGesture`); send through the media queue (`enqueueDrawing`), and do not render the shell before that queue has been read; remember removals until the upload they race has settled (`lib/removals.ts`).
**Evidence:** `e2e/tests/drawing-pages.spec.ts` ("leaving a drawing before it has loaded leaves it as it was", "without a connection a drawing is on its note at once…"), `offline-pwa.spec.ts` ("a drawing opened again has the ink it was last left with, offline too"), `lib/drawing-pages.test.ts`, `lib/removals.test.ts`; the overwrite was reproduced on the old code before the fix (2026-12-23).
