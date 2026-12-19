---
name: Playwright route globs match the query string too
description: A route for "**/audio" stopped intercepting once uploads gained "?id=", so a test meant to slow the upload silently did nothing
type: project
category: gotcha
date: 2026-12-19
---
`page.route('**/api/notes/*/audio', …)` does not match `/api/notes/<id>/audio?id=<uuid>`: the glob is tested against the whole URL. End such globs with `*` (`'**/audio*'`) or use a RegExp.

**Problem/Context:** queued uploads now carry their attachment id as `?id=` (DECISIONS #63). `audio.spec.ts` held the upload open with a route to close the editor mid-flight; the route stopped matching, the upload answered at once, and the test failed far from the cause (the editor still open after a reload).
**How to apply:** whenever an API URL gains a query parameter, grep the e2e suite for routes on that path.
**Evidence:** fixed in `audio.spec.ts` ("a take made and closed while still uploading keeps its note"), 2026-12-19.
