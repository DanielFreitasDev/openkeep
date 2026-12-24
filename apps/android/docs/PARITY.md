# Parity with Google Keep for Android

The app is meant to look, move and behave like Google Keep for Android 5.26.501.02.90. This page
lists every place where it does not, and why. Whatever is not listed here is a bug: check this
page before you report or "fix" a difference.

How each screen compares today is in the [validation report](parity/V3-REPORT.md). The
[matrix](parity/MATRIX.md) tracks every feature of the original.

## Differences on purpose

### OpenKeep is not Keep

- **Name, logo and artwork.** The app carries its own name and notebook. The background
  pictures of notes are its own as well.
- **Signing in** asks for the address of a server. Password reset, two-step codes, passkeys and
  other sign-in providers belong to it.
- **Typeface.** Google Sans and Google Sans Text come from Google Play's font provider, which
  serves them to any app. The product name in the header uses Google Sans, because Keep's own
  typeface for it is not served. See [the fonts](parity/FONTS.md).
- **Google's services.** Deletion warnings, Settings and the like name OpenKeep. There is no
  Gemini, no "Report abuse" and no suggestion of grocery items while typing a list.
- **What only OpenKeep has** stays out of Keep's own menus. It has a section named "OpenKeep
  extras" in the drawer, in Settings and at the end of a note's menu, which makes that menu
  one row taller.

### Decided by the server

- Labels can be nested and are unique among their siblings, so a name cannot contain "/".
- A note holds 25 attachments; Keep takes 50.
- The trash is emptied after the time that the server sets, and the texts say so.
- People show by the first letter of their address. The server has no pictures of them.
- Pictures it does not take, such as HEIC, are converted to JPEG at 95 % quality.
- A share that is longer than a note may be is cut to fit, and the app says so.

### Reminders

- **They ring by themselves.** Keep hands its reminders to Google Calendar, which shows the
  notification. OpenKeep follows Calendar's look, rules and wording without needing it.
- Tapping the notification opens the note. "Reschedule" opens Keep's own "Remind me later" over
  the note; Calendar has a slightly different list of times there.
- On a server that does not record completed reminders yet, a reminder that rang shows struck
  through after the next sync. A repeating one goes on to its next time. That server's own Web
  app does the same.
- If notifications are off, the system's question comes before Keep's dialogs, for as long as the
  system allows asking.
- The calendar of the date picker opens on the day the dialog shows. Keep's opens on the day in
  UTC, which can be another one in the evening.
- After canceling a picker, the field shows what will be saved. Keep's stays at "Custom…".
- "The date has passed" goes away as soon as the date is corrected.
- A rule reads "Every weekday (Mon–Fri)" only if it repeats every week.

### Deleting

- "Delete both" removes the reminder and moves the note to the trash. "Delete note only" keeps
  the reminder on the note, where it is silent until the note is restored.
- Deleting a note that somebody else shared leaves it, after the time that the snackbar offers
  to undo it.

### Notes and pictures

- A change made without a connection is not lost when somebody else shows or hides the checkboxes
  meanwhile. Keep loses it. See [both sides](OFFLINE.md#when-a-note-changed-on-both-sides).
- A picture, also one that is dragged, is announced as "Image", not by its file name.
- "Couldn't load image" is legible in both themes; Keep's text is dark on dark.
- A picture cannot be dragged while a double tap still zooms it.
- Text that is dragged and let go where it came from stays there.
- Pictures dragged from a file manager can be let go on the board as well.
- Styled text that other apps share keeps its words together.
- A recording that another app shared plays at the speed it was made at. Keep converts it and then
  plays it at half speed.
- A second share takes the place of a form that is still open.
- If the device turns while a share says where it was saved, the message stays and the form
  still closes.
- A selected card looks pressed only after a change to its own note. In Keep other changes can
  cause that, too.

### Collaborators

- A note is shared with people who have an account on the same server. Whoever cannot be added is
  listed on the screen like the people Keep could not share with, and the reason stands under the
  address.
- Suggestions are the people on the account's other notes. Keep has those as well, but looks into
  the phone's contacts too; OpenKeep does not ask for them.
- "Share as view only", among a note's extras, adds people who can read the note but not change it.
  They have "Can view only" under their name. Only the owner can take them off again.
- Turning the device keeps the address that is being typed. Keep loses it.
- Leaving the field with the Tab key keeps the letters as they were typed. Keep turns them into the
  beginning of a list, brackets included.

### Drawings

- The ink is OpenKeep's own. The width of the strokes, the eraser, selecting and zooming were
  measured against Keep; the edges of a stroke differ by single pixels.
- A drawing's picture is sharper than Keep's.
- The names of the pens and "Clear canvas" are translated.
- A hardware keyboard works: Escape leaves the drawing, Ctrl+Z and Ctrl+Y undo and redo.
- The chosen colors survive turning the device.
- The tools do not flash before the paper shows, and Back leads to the note even after the
  device was turned during a new drawing.
- There is no recognition of handwriting.

### Not taken over from Keep

- The dark layer that stays over the "+" button after creating a note with a hardware
  keyboard. It is a flaw of the original.
- A note that is opened from its card with Enter takes the focus right away. In Keep the focus
  stays on the card underneath, and Tab does nothing.
- Going to another section by the drawer over an open note does not show the notes for a moment
  in between.
- The shortcuts that move between Keep's two panes (Ctrl+Shift+T, comma and period).

### Older versions of Android

Keep 5.26.501 needs Android 12L, so there is nothing to compare with below that. OpenKeep runs from
Android 8 on and looks the same there, as far as the system allows:

- Dynamic colors begin with Android 12. Before that the app has the colors Keep has without them.
- Up to Android 12 the system draws its three buttons in white over every sheet, so a sheet has
  a dark bar behind them there.

## Still missing

|What|Keep|OpenKeep|
|---|---|---|
|Widgets|Three: quick capture, a collection of notes, a single note|One that shows a collection or a note|
|Account menu|Switches accounts from the picture in the header|"Manage accounts" lists them|
|Tablets|Two panes, and menus in place of sheets|The layout of phones|
|Background pictures|Nine full scenes|Simple line art; the scenes are still to be drawn|
|Lock-screen notes|On devices that offer them|None|

## Comparing the two apps

1. Use two emulators with the same image, size, density, font scale, language, contrast and
   wallpaper. Give both accounts the same notes. Never use personal ones.
2. Compare whole screens without masks before looking at a single part. Name what differs on
   its own, such as the clock, and do not hide it.
3. A picture is only as good as its moment. For motion, slow the animations down, or read the
   views' positions from the device at every frame.
4. Views tell more than pixels: `dumpsys activity PACKAGE/ACTIVITY` lists every view with its
   position and state, in Keep as well.
5. Leave Keep's code, pictures and fonts out of this repository.

The [component notes](parity/COMPONENTS.md), [icons](parity/ICONS.md) and
[static inventory](parity/STATIC.md) describe what was found in the original.
