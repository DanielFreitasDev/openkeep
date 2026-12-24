---
name: Testing Android reminders - force-stop, clock, jobs and the permission dialog
description: am force-stop cancels alarms, am kill does not; periodic jobs obey the clock; the notification question is asked twice at most, then refused silently
type: project
category: gotcha
date: 2026-12-23
---
- **`am force-stop` cancels alarms and notifications** of the app. A phone does not do that by itself. `am kill` ends the process and keeps both.
- **Doze:** `cmd deviceidle force-idle`, back with `unforce`. `dumpsys alarm` shows the window and why an alarm may be exact.
- **Clock:** `settings put global auto_time 0`, then `date`. WorkManager runs a periodic job forced with `cmd jobscheduler run -f` only if its own clock says that the time has come, so move the clock ahead first.
- **Permission:** the system asks for `POST_NOTIFICATIONS` twice at most. From then on it answers "denied" at once and shows nothing. `ReminderPermit` recognizes that by `shouldShowRequestPermissionRationale` before and after the question. Reset with `pm clear-permission-flags PACKAGE android.permission.POST_NOTIFICATIONS user-set user-fixed`.
- **Settings:** if the app may notify but the channel is off, `ACTION_APP_NOTIFICATION_SETTINGS` is the wrong page; use the channel's. With the app itself blocked, the channel's page is the wrong one.
- **Canceled notifications** can still be in `activeNotifications` right after `cancel` or `cancelAll`: the system takes them away in its own time. A test has to wait for it.
- **`service call notification 1`** is `cancelAllNotifications`, not a query.
- **A status bar icon** is only its alpha channel: a launcher mask shows as a dot.

**Evidence:** all of it met on API 35 while building `Alarms.kt` on 2026-12-23 and 2026-12-24.
