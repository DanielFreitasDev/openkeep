# OpenKeep API contracts

Source of truth is the repository's [OpenAPI](../../../docs/openapi.json), the server route handlers and [shared schemas](../../../packages/shared/src/schemas). All paths below are under `/api`. Access requires the account's session cookie and matching Origin. WS uses the same origin and session. IDs are UUIDs except Better Auth user IDs.

|Endpoint|Android use|
|---|---|
|POST auth/sign-in/email, GET auth/get-session|Establish and confirm email login. Persist cookies by account.|
|GET notes?view=active, archived, trash, templates|Read the four arrays of FullNote. Per-user state and collaborators arrive with each note.|
|POST notes, GET/PATCH/DELETE notes/{id}|Client UUID, canonical HTML, text merge and permanent removal after trash.|
|PATCH notes/{id}/state|Private pin, archive, position, color, background and sharing acceptance.|
|POST notes/{id}/trash, restore, convert, copy|Use the corresponding subresource. A conversion returns FullNote.|
|POST notes/{id}/items, PATCH or DELETE items/{itemId} under a note|Server-generated item IDs. The next fetch incorporates cascade changes.|
|GET/POST labels, PATCH/DELETE labels/{id}, PUT/DELETE notes/{id}/labels/{labelId}|Per-user label tree and membership.|
|PUT/DELETE notes/{id}/reminder|UTC instant, IANA zone, optional recurrence. The picker sets one-shot, daily, weekly, monthly and yearly rules. POST notes/{id}/reminder/snooze updates the occurrence.|
|POST notes/{id}/attachments, audio, files, drawings|Multipart file, drawing JSON first for drawings. GET attachments/{id}/file for originals. PUT attachments/{id}/drawing replaces vectors.|
|POST notes/{id}/image-text, POST attachments/{id}/transcript|Existing server OCR and speech engines. Results depend on instance configuration.|
|POST notes/{id}/collaborators, DELETE collaborators/{userId} under a note|Invite an existing email with viewer or collaborator role, remove a member.|
|GET notes/{id}/versions and POST versions/{versionId}/restore under a note|Review timestamps and restore a server version.|
|GET link-previews, POST notes/{id}/ai, POST notes/{id}/google-docs|Preview metadata, optional title/summary, Drive export via an existing Web grant.|
|WS ws|Authenticated invalidation, followed by an API reconciliation.|

401 requires a new login. A trapped 409 keeps the draft pending. Owner-only routes and viewer restrictions are enforced server-side. No calls use Keep's private services.
