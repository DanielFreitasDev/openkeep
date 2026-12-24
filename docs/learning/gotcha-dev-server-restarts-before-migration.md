---
name: The API dev server restarts before a new migration exists
description: tsx watch restarts when a schema file is saved and runs the migrations there are; after db:generate, touch a server file or every read fails
type: project
category: gotcha
date: 2026-12-23
---
Saving a file in `apps/server/src/db/schema/` restarts the API at once, and it runs the migrations there are at boot. The one for that change has yet to be written by `db:generate`, so every read fails with `column … does not exist`, and the new file under `drizzle/` does not restart anything.

**How to apply:** generate the migration, then `touch apps/server/src/app.ts`.
**Evidence:** seen on 2026-12-23 with `notes.hidden_things`.
