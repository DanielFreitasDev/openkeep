# Parity with Google Keep for Android

The app is meant to look, move and behave like Google Keep for Android 5.26.501.02.90. This page
lists every place where it does not, and why. Whatever is not listed here is a bug: check this
page before you report or "fix" a difference.

How each screen compares today is in the [validation report](parity/V3-REPORT.md). The
[matrix](parity/MATRIX.md) tracks every feature of the original.

## Differences on purpose

### OpenKeep is not Keep

- **Name, logo and artwork.** The app carries its own name, and the lightbulb of the Web app. The
  notes that the widgets show as samples are its own as well.
- **Background pictures.** The nine themes, their names and the color a note takes on with them are
  Keep's, and so is how a picture lies behind a note and its card. The drawings are OpenKeep's own. They
  are drawn so that text stays legible over them, by day and by night. The Web app has simpler ones
  for the same themes.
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

### Accounts

The page behind the letter in the header is the one Google's apps share, with these differences:

- "Manage your OpenKeep account" opens the account on its server, in the browser.
- The foot of the page names the server and the version of the app. Google has links to its policies
  there.
- "Manage accounts on this device" opens the app's own list, which is also where one signs out.
- The name and the picture are not changed from here, so there is no pencil on the picture.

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

### Searching

- The words of a search may be spread over a note, such as one in the title and another in a label.
  Keep wants all of them in the same place.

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

### Widgets and notes opened from outside

- The pictures in a widget are sharp. Keep enlarges small ones.
- The quick capture widget only asks for the account. Keep goes on to ask for notes, which that widget
  does not show.
- A note that was archived stays in the widget that shows it alone.
- The items of a note that one can only read cannot be checked in its widget.
- The boxes of the items and the "+" of the smallest widget have a name for screen readers.
- The widgets for one note and for quick capture remember their choice while its account is signed
  out. Keep asks for it again.
- Whoever refuses the microphone for the first time after "New audio note" is back on the home screen.
  Keep leaves an empty window open.
- A new audio note opens the app's own recorder, not Google's dialog for speech.

### What other apps ask for

Another app, or the assistant of the phone, can ask for a new note, a new list or a search.

- Whoever asks for a list gets one. In Keep that is a text note, unless the other app knows a private
  word for it.
- The words for a new note may come under the names that Google documents for them. Keep only knows
  the names that Android has for what is shared, and otherwise opens a blank note.
- A search may name its words the way Android does. Keep then shows the board.

### Not taken over from Keep

- The dark layer that stays over the "+" button after creating a note with a hardware
  keyboard. It is a flaw of the original.
- A note that is opened from its card with Enter takes the focus right away. In Keep the focus
  stays on the card underneath, and Tab does nothing.
- Going to another section by the drawer over an open note does not show the notes for a moment
  in between.
- With a hardware keyboard the app begins at the search bar. Keep names it as the one to begin at,
  but most of the time ends up at the picture of the account.
- After the device was turned, the keyboard of a search is always back, and the page of the accounts
  is where it was before. In Keep the one now and then stays away and the other can end up lower.

### Large screens

- The popup with times to be reminded at is a little wider than Keep's, because it says "Tomorrow
  morning" and "Tomorrow evening". Keep cuts these short.
- When one side has the window to itself, the divider tells a screen reader which one. Keep has the
  words for that and never says them. A screen reader can also move the divider step by step, not
  only from one edge to the other.
- After a note was opened with Enter, the focus stays on its card. Keep hands it to the first card.
- Pinning the open note shows on the board at once. In Keep that takes some three seconds.
- A new drawing shows on its card at once. Keep has a gray square there until the picture is ready.
- A screen reader does not get to the board and the note while labels or people lie over them.
- When a note in a window of its own is put away in the other window while its pictures are open, the
  board takes its place. Keep leaves that window blank.

### Screen readers

- The round pictures under the headings of the search have names, and so has the switch that turns a
  repetition on. In Keep they are silent.
- In the list of labels for a note a screen reader reads the box, with the name of its label. Keep
  has it read the row.

### Older versions of Android

Keep 5.26.501 needs Android 12L, so there is nothing to compare with below that. OpenKeep runs from
Android 8 on and looks the same there, as far as the system allows:

- Dynamic colors begin with Android 12. Before that the app has the colors Keep has without them.
- Up to Android 12 the system draws its three buttons in white over every sheet, so a sheet has
  a dark bar behind them there.
- Before Android 12 a widget cannot be told its exact size. The one for quick capture is a bar or its
  smallest form there, never a flower, and the launcher shows drawings in place of samples. A note
  with a background picture has only its color in a widget.

## Still missing

|What|Keep|OpenKeep|
|---|---|---|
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
