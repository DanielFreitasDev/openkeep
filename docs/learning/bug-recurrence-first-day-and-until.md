---
name: An RRULE does not promise that the day it was set on is an occurrence, and UNTIL is UTC
description: A weekly rule set on a day it does not fall on rang that day, and the end of a repetition was off by the time zone
type: project
category: bug
date: 2026-12-23
---
Compute the first occurrence from the rule, and write `UNTIL` as an instant in UTC.

**Problem/Context:** the server expands rules in wall-clock time with `rrule`. Two assumptions were wrong. `remind_at` was taken as the first occurrence even when the rule excludes it (every Monday, set on a Thursday), so it rang on the Thursday; RFC 5545 calls that DTSTART outside the set, and `COUNT` counts only what matches. And `UNTIL` was compared as if it were in the reminder's zone, while the RFC has it in UTC when DTSTART has a zone, so a repetition ended a day early or late near midnight.
**How to apply:** `firstOccurrence` and `wallRule` in `apps/server/src/lib/recurrence.ts`; clients send any date and show what the server answers. Weeks count from the date that was set: every two weeks on Monday, set on Thursday 24 December, starts on 4 January, the same as Keep. `rrule` works in whole seconds and its `after` is strict.
**Evidence:** `recurrence.test.ts`, `reminders.test.ts`; the Monday case set on keep.google.com the same day (2026-12-23).
