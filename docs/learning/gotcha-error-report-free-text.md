---
name: Error messages quote user content, so scrubbing patterns alone leak it
description: An error report must not carry note text; emails and tokens are matchable, quoted prose and ORM query echoes are not, so they are emptied by shape
type: project
category: gotcha
date: 2026-12-19
---
When building an error report, empty quoted prose and drop what the ORM echoes of a failed query; patterns for emails and tokens do not catch a note's words.

**Problem/Context:** the first integration test for error reporting threw `could not save "my secret diary entry" for ana@example.com`. The email and the token were scrubbed, the diary text went to the endpoint untouched. Libraries quote the value they choked on, and Drizzle's `DrizzleQueryError` message is the whole SQL plus `params:`, which is the note.

**Why it matters:** free text has no recognisable shape. A hand-written allow-list of event fields is not enough if the message field itself carries content.

**How to apply:** `scrubText` in `packages/shared/src/lib/scrub.ts` empties a quoted stretch that contains whitespace or is over 40 characters (keeping `reading 'map'`), cuts everything after `Failed query:`/`params:`, and the reporter reports an ORM failure by its cause's message and SQLSTATE. Keep a test with a quoted sentence in a thrown error. DEPLOYMENT still calls the result best effort.

**Evidence:** `apps/server/test/integration/error-reporting.test.ts` failed on the first run with the diary text in the envelope; it passes after the quoted-prose rule.
