# Offline behavior

Everything a user does with notes, checklists, labels, reminders, collaborators, pictures and
drawings works without a connection. Like Keep, the app does not say that it is offline. Only a pull to
refresh does, with "No connection." and "Retry".

## What the device keeps

Each user on each server has a database, a folder for files and preferences of their own.

|Table|Holds|
|---|---|
|`notes`|Every note as it is on the device, what the server last had of it, a revision and whether there is something to send|
|`labels`, `label_changes`|The labels, and what has yet to happen to them on the server|
|`uploads`|What has yet to happen to attachments, in order: added, drawn again, taken away|
|`ids`|Which id the server gave to a label or drawing made here|
|`refused`|Whom a note could not be shared with, and why|

The database is at version 3. Versions 1 and 2, up to app 1.61, are upgraded in place and keep
what was waiting in them.

## How a change travels

1. The change is written to `notes`, next to the state the server had before it. The screen
   shows it at once.
2. A background job sends it as soon as there is a network. While the app is open it does not
   wait for the job.
3. The server's answer becomes the new base. If the note has changed again by then, that
   change stays and goes next. The answer may bring something that was not on the screen yet,
   such as a line that somebody else wrote. To go on writing does not take that back.
4. The notes, labels and settings of the server are taken in. Notes with something to send are
   left as they are.

The device also decides where a note is on the board. What is pinned, archived or restored goes
to the top, and "Undo" puts it back where it was. Only a new note gets its final place from the
server, because two devices could have chosen the same one.

A note is created with an id from the device, so a repeated request does not make a second
one. A new picture, recording or file carries an id too, and the position of a new list item
contains one. Drawings carry an id on servers that accept it; for others the app looks for the
drawing before it sends it again. The app also remembers the last words it sent. If the answer
gets lost, it finds them on the server and does not take them for somebody else's.

List items get an id from the server. When a list becomes text the server drops its items, and
when it is a list again they are new ones with new ids. The app remembers which one became which,
so that the items on the screen and those on the server stay the same ones.

What changes while a sync is under way is sent right after it. A failed try is repeated after
30 seconds, then a little later each time. Coming back online while the app is open repeats it
at once.

## Several accounts

All signed-in accounts are kept up to date in the background, with their notes, labels,
settings and reminders. Pictures and recordings of an account are fetched once it is opened,
because a long download would hold up the account on screen.

An account can only be removed from the device once nothing of it waits to be sent.

## Reminders

The device works out by itself when reminders are due, also for the next times of a repeating
one, so they go off without a connection. A rule that ends after a number of times is the
exception: only the server knows how many are left, so the times after the next one wait for a
sync.

"Mark completed" and "Reschedule" count at once. Servers that do not know completed reminders
yet find out by themselves within a minute that a reminder went off. Until then the app
keeps showing what the user did.

## Deleting

Deleting a note moves it to the trash. If a collaborator deletes a shared note, they leave it.
The device waits ten seconds before it tells the server so, because the snackbar can still
take that back.

A note that was left empty is removed. It stays if somebody has written in it on another
device.

## Sharing

People are put on a note, taken off it or given another role like anything else about it, and the
server hears of it with the next sync. Only then does it say whether they have an account and accept
shared notes. Whom it refuses stays off the note, and the app remembers them with the reason until
the user removes the message or tries again.

Whoever leaves a shared note sends what they had changed in it first. If they may only read it by
then, they leave without.

## What needs a connection

- Signing in.
- Text recognition, transcription, summaries, title suggestions and older versions of a note.
- Copying a note that has attachments, and copying notes to Google Docs.
- Pictures and recordings that this device has not fetched yet. A gray field shows in place of
  such a picture.

## When a note changed on both sides

Nobody is asked anything. The rules are those of Keep, measured on 2026-12-24 with its Android
app offline and its web page changing the same notes:

|Changed here|Meanwhile elsewhere|Result|
|---|---|---|
|Title or text|Title or text|Changes to different places both count. Of two to the same place both stay, the ones from here first. The server merges them.|
|The words of a list item|The words of the same item|The same rule. The app merges them.|
|A list item|The item was deleted|The item comes back with the change|
|A list item was deleted|The item was changed|The item stays deleted|
|Color, pin, archive, labels|The same|The last one to arrive counts, which is this one|
|Collaborators|Other collaborators|Both count|
|Anything but the end of a reminder|The note went to the trash|The note comes back with the change|
|Anything|The note was deleted for good|The note is gone here too|
|Something in the list|The checkboxes were hidden|The change goes into the text. Keep loses it.|
|Something in the text|The checkboxes were shown|The list stays, and the text from here is below it. Keep loses the change.|

If somebody shared the note, their putting it in the trash or no longer sharing it counts as
deleting it for good.

The version history on the server has the text of both sides from before a merge.

## When something cannot be sent

- **The note became read-only** or was locked elsewhere. The app keeps what is on the device
  and says that it could not be sent.
- **The server refuses an attachment** for good. The entry stays in the queue with the note.
- **Something else than OpenKeep answers**, such as a proxy that says "not found". The app only
  takes a note for deleted if the server itself says so.

Signing out keeps the notes on the device for the next time. To get at unsent changes, sign in
to the same address with the same account; do not clear the app's storage or uninstall it
before that. The copy on the device is no backup.
