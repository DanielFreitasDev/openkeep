---
name: Open an account's Android database through one shared Store
description: several SQLiteOpenHelpers on one file race in onCreate and onUpgrade ("table notes already exists") and close the app; use Store.of
type: project
category: bug
date: 2026-12-23
---
`SQLiteOpenHelper` reads the version of the file before it begins the transaction that sets it up. Two helpers on the same file can both read version 0, wait for each other and run `onCreate` one after the other. The second one fails with `table notes already exists`, and an upgrade fails with `duplicate column`.

**Problem/Context:** every `Account` object had a `Store` of its own. Right after signing in, the reminder check opened the file on its thread while the board did so on another, and the app closed. The same happens on the first start after an update, when the receiver of `MY_PACKAGE_REPLACED`, the sync job and the board all meet an old file.

**Fix:** `Store.of(context, key)` hands out one `Store` per account for the whole process; the class synchronizes opening by itself. Nobody closes it. `Store.delete()` closes and deletes the file under the same lock, so that nobody can write to a file that is already gone.

**How to apply:** never construct `Store` outside of tests that open old files. The same goes for any new `SQLiteOpenHelper`.

**Evidence:** `SyncTest.anAccountCanBeOpenedFromSeveralSidesAtOnce` fails on the first try with one store per account and passes with the shared one.
