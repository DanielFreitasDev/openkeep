# The server API, as the Android app uses it

The app talks to the same API as the Web app. The [OpenAPI document](../../../docs/openapi.json),
the route handlers and the [shared schemas](../../../packages/shared/src/schemas) define it. This
page only tells which parts the app relies on. All paths are under `/api` and need the
account's session cookie and an `Origin` that is the server itself.

|Endpoint|Used for|
|---|---|
|`POST auth/sign-in/email`, `GET auth/get-session`, `POST auth/sign-out`|Signing in with email and password, and out. Other ways to sign in go through the browser.|
|`GET meta`|What the server offers, and how long it keeps the trash|
|`GET notes?view=active\|archived\|trash\|templates`|All notes, with their labels, reminder, attachments and people|
|`POST notes`, `GET\|PATCH\|DELETE notes/{id}`|Notes are created with an id from the device. Text goes with a fingerprint of its base, for the server to merge.|
|`PATCH notes/{id}/state`|What each person has for themselves: pin, archive, position, color, background|
|`POST notes/{id}/trash`, `restore`, `convert`, `copy`, `POST notes/trash/empty`|The actions of the same names|
|`POST notes/{id}/items`, `PATCH\|DELETE notes/{id}/items/{itemId}`|Checklist items. The answer to a check also tells which others changed with it.|
|`GET\|POST labels`, `PATCH\|DELETE labels/{id}`, `PUT\|DELETE notes/{id}/labels/{labelId}`|Labels, and which notes carry them|
|`PUT\|DELETE notes/{id}/reminder`|A time in UTC, a time zone, an optional rule, and whether it is for the whole day|
|`POST notes/{id}/reminder/snooze`, `dismiss`, `complete`|What became of a reminder that rang. Servers without `complete` get a `dismiss` instead.|
|`POST notes/{id}/attachments`, `audio`, `files`, `drawings`|New attachments, with an id from the device in `?id=`. The strokes of a drawing go before its picture.|
|`GET attachments/{id}/file`, `GET\|PUT attachments/{id}/drawing`, `DELETE attachments/{id}`|Their contents, and removing them|
|`POST notes/{id}/image-text`, `POST attachments/{id}/transcript`, `POST notes/{id}/ai`, `POST notes/{id}/google-docs`|Extras, for servers that have them configured|
|`POST notes/{id}/collaborators`, `PATCH\|DELETE notes/{id}/collaborators/{userId}`|Adding and removing people, changing their role, and leaving a note|
|`GET notes/{id}/versions`, `POST notes/{id}/versions/{versionId}/restore`|Older versions of a note|
|`GET link-previews?url=`|Title and picture of a linked page|
|`GET\|PATCH settings`|The settings that belong to the account|
|`GET ws`|Says that something changed; the app then asks what|

A 401 leads back to signing in. A 409 keeps the change on the device. 429 and errors of the
server are tried again later. The app never calls Google Keep.
