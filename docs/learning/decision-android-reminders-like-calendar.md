---
name: Android reminders ring by the rules of Google Calendar
description: Keep's reminders are rung by the Calendar app, so OpenKeep copies its rules; one exact alarm for all accounts, told again daily for 14 days
type: project
category: decision
date: 2026-12-23
---
Keep 5.26 shows no notification of its own. Its reminders are Google Tasks, and the Google Calendar app on the device rings for them, for every account.

**Decision:** OpenKeep rings by itself, the way Calendar does: `setExactAndAllowWhileIdle`, a high-importance channel, title "Title - text", the account in the header, "Mark completed" and "Reschedule", again every 24 hours until somebody has swiped or opened it, for at most 14 days. A reminder that the device learns of late rings at once.

**Why not the server:** push needs Google's services or a socket that the system closes, and a reminder must ring without a connection.

**Limits:** `USE_EXACT_ALARM` would need a review on Google Play; the app is not distributed there. On Android 12 the user can take the permission back, and reminders are then some minutes late. Repeating rules with a number of times need the server for all but the next one.

**How to apply:** `Reminders.kt` has the rules without any Android in them. Add cases to `AlarmsTest` before touching them.

**Evidence:** measured with Calendar 2024.13 and Keep side by side on 2026-12-23: to the second with the app killed and the device in deep Doze.
