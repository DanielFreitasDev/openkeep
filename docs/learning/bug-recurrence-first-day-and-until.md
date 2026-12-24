---
name: An RRULE's first day may be no occurrence, its UNTIL is UTC, and it may never fall on anything
description: A weekly rule set on a day it does not fall on rang that day, the end of a repetition was off by the time zone, and a rule that never matches stopped the whole server
type: project
category: bug
date: 2026-12-23
---
Compute the first occurrence from the rule, write `UNTIL` as an instant in UTC, and never let `rrule` look for the next one without a limit.

**Problem/Context:** the server expands rules in wall-clock time with `rrule`. Two assumptions were wrong. `remind_at` was taken as the first occurrence even when the rule excludes it (every Monday, set on a Thursday), so it rang on the Thursday; RFC 5545 calls that DTSTART outside the set, and `COUNT` counts only what matches. And `UNTIL` was compared as if it were in the reminder's zone, while the RFC has it in UTC when DTSTART has a zone, so a repetition ended a day early or late near midnight.
**How to apply:** `firstOccurrence` and `wallRule` in `apps/server/src/lib/recurrence.ts`; clients send any date and show what the server answers. Weeks count from the date that was set: every two weeks on Monday, set on Thursday 24 December, starts on 4 January, the same as Keep. `rrule` works in whole seconds and its `after` is strict.
**A rule can also hold the server up (2026-12-23):** `rrule` walks every candidate in one synchronous loop, up to the year 9999. `FREQ=SECONDLY;BYMONTH=2;BYMONTHDAY=30` is valid and never matches, so one request through the API, or one stored row at the minute's job, stopped every other request. `parseRule` refuses rules shorter than hourly and those with more than 96 named times a day, and `nextOccurrence` counts the steps and gives up after 50,000. The count is read through a getter on `options.interval`, which the library asks for at each step: it has no hook of its own.
**Evidence:** `recurrence.test.ts`, `reminders.test.ts`; the Monday case set on keep.google.com the same day (2026-12-23).
