---
name: Shared, dropped and pasted content is readable only for a while
description: URI permissions end with the receiving activity, the ContentInfo or the drop permission; copy the bytes first and ask for the permission before the type
type: project
category: gotcha
date: 2026-12-23
---
- **Share:** the permission ends with the activity that received the intent. `ShareActivity` copies the files before it finishes.
- **Paste and keyboard:** it lasts as long as the `ContentInfoCompat` is referenced. Keep the object until the copy is done.
- **Drop from another app:** nothing can be read, not even the type, before `requestDragAndDropPermissions`. Ask for the permission, then for the type.
- **`event.localState`** is only there for drags that began in the same activity.
- **`singleTop`:** a second share arrives in `onNewIntent`. An identical `am start` only brings the task to the front, which looks like a lost share in a test.
- **Pictures:** apply the EXIF rotation; `HEIC` and `AVIF` need converting for the server.
- **`FLAG_ACTIVITY_NEW_DOCUMENT` on a picker** loses the answer if the user comes back through the launcher.

**How to apply:** go through `Receiving.kt` and `Sources.kt` for anything new.

**Evidence:** measured with Files, Photos and a small test app on API 35, 2026-12-22 and 23.
