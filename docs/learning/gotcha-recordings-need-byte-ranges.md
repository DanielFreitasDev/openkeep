---
name: A recording cannot be moved within unless the server answers byte ranges
description: Chrome resets currentTime to 0 without a 206; the Cache API refuses to store a 206; MediaRecorder writes no duration; createImageBitmap refuses photos an img shows
type: project
category: gotcha
date: 2026-12-23
---
Media needs `Accept-Ranges` and `206 Partial Content` all the way, including from the service worker.

**Problem/Context:** pressing the middle of a recording sent it back to the start, in the app and on the public page: Chrome asks for `Range: bytes=N-`, and a plain 200 makes it start over.
- The API answers ranges from both storage drivers (`lib/byte-range.ts`, `Storage.open(area, key, range?)`).
- **The Cache API throws on a 206**, so the service worker stores the whole file and cuts the part out of it itself (`lib/media-parts.ts`). In Workbox, a plugin with `cacheWillUpdate` replaces the default "200 only" rule.
- **Chrome's `MediaRecorder` writes no duration.** It reads `Infinity` until the player is sent to a very large time; after a new `src` it is `NaN`, so test for `=== Infinity`. Stopped at once, it hands over an empty piece: say so instead of uploading it.
- **`createImageBitmap` refuses a photo with missing last bytes that `<img>` shows.** Measure a picture with `new Image()`, as Keep does.
**Evidence:** `byte-range.test.ts`, `storage-drivers.test.ts`, `media-parts.test.ts`, `audio.spec.ts` "Keep’s player: one mark on the card, and in the note a line to any point" (2026-12-23).
