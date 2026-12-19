---
name: A wall time that does not exist must be read with the offset before the gap
description: wallToUtc put 02:30 on a spring-forward night an hour early (and São Paulo's 00:30 on the previous evening), so the fire job and any calendar built on it were off; it now follows RFC 5545
type: project
category: bug
date: 2026-12-19
---
`wallToUtc` (`apps/server/src/lib/recurrence.ts`) turns a wall time in an IANA zone into an instant. For a wall time inside a spring-forward gap, a two-pass offset guess lands on the wrong side depending on the sign of the zone's offset.

**Problem/Context:** a daily 02:30 reminder in `America/New_York` came out as 06:30Z on 2026-03-08, which is 01:30 EST, an hour early. In `America/Sao_Paulo` the 2018-11-04 midnight gap put 00:30 at 02:30Z, which is 23:30 on the previous evening, so an occurrence belonged to the wrong calendar day. Berlin happened to come out right.

**Why it matters:** the fire job uses the same function, so such reminders fired early. A calendar built on it draws the entry on the wrong day.

**How to apply:** RFC 5545 says a repeated hour is its first occurrence and a missing time is read with the offset in force before the gap (02:30 becomes 03:30 EDT). The function now tries the offsets a day either side of the guess, keeps the candidates that round-trip, and falls back to the pre-gap offset. Pin DST cases for New York, Berlin and São Paulo in `recurrence.test.ts` and `reminders/occurrences.test.ts`.

**Evidence:** probed on 2026-12-19 with `expandReminder` before the fix (values above); the new tests fail on the old implementation.
