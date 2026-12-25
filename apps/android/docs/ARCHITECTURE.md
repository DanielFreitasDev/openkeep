# Architecture of the Android app

The app is a client of the OpenKeep server and keeps a full copy of an account's notes on the
device. It has two halves: the screens, built to be told apart from Keep's by nothing but
their name, and the notes underneath, which work the same with and without a connection.

## Screens

Keep's Android app is made of Android views, not of Compose, so the screens that exist in Keep
are made of the same classes: `RecyclerView`, `DrawerLayout`, `CoordinatorLayout`,
`FlexboxLayout` and Material Components. Text is measured, shadows are cast and lists settle
the way they do there, because the same code does it. Compose holds the app together: it keeps
the state of the open screen and draws what Keep does not have, such as signing in.

|Part|Where|Notes|
|---|---|---|
|Activity and state|`MainActivity.kt`|One activity for the board and the open note. It is made anew when the device turns or shares its screen, so everything a user has begun lives in saved state or a `ViewModel`. The notes that were read are retained, for the board to be there in the first frame.|
|Board|`Board.kt`, `BoardView.kt`, `BoardPane.kt`, `BoardCards.kt`, `BoardGestures.kt`, `Swipe.kt`|`Board` decides which notes show and in what order; `BoardView` draws them. While a note covers the board, the cards wait until the note has been left alone for a second.|
|Drawer, search, sorting, labels, settings|`BoardDrawer.kt`, `BoardSearch.kt`, `Sorting.kt`, `Labels.kt`, `Settings.kt`|What only OpenKeep has sits in groups named "OpenKeep extras", after everything of Keep's.|
|Collaborators|`Collaborators.kt`|A screen over everything else. It changes nothing before "Save", and then only the note on the device; `Sync.kt` tells the server.|
|Open note|`Editor.kt`, `EditorView.kt`, `EditorRows.kt`, `RowList.kt`, `EditorField.kt`, `Draft.kt`|A second screen inside the drawer's layout. `Draft` holds the text, the steps to undo and the checklist rules and knows no views.|
|Moving between the two|`NoteStage.kt`, `Motion.kt`|The card grows into the note and back.|
|Large screens|`Panes.kt`, `Screens.kt`, `NoteWindow.kt`|See [below](#large-screens-and-several-windows).|
|Page of the accounts|`AccountMenu.kt`, `AccountDisc.kt`, `Accounts.kt`|A dialog of views behind the letter in the header. A swipe over the letter changes the account without it.|
|Widgets|`Widgets.kt`, `WidgetRows.kt`, `WidgetSetup.kt`|See [below](#widgets-and-other-ways-in).|
|Sheets and dialogs|`NoteSheet.kt`, `EditorSheets.kt`, `Dialogs.kt`, `ReminderDialog.kt`, `RepeatDialog.kt`, `Options.kt`|Material Components' own bottom sheets, alert dialogs and pickers.|
|Pictures|`Pictures.kt`, `PhotoActivity.kt`, `PhotoView.kt`, `Attachments.kt`|Glide loads them, as in Keep. The viewer is an activity of its own.|
|Drawings|`DrawingScreen.kt`, `DrawingCanvas.kt`, `Drawing.kt`, `DrawingPage.kt`, `Ink.kt`, `InkShapes.kt`, `InkPainter.kt`|The shapes of the strokes come from a port of the Web app's ink model. Keep's own engine is native code of Google's and is not used.|
|Sharing to the app|`ShareActivity.kt`, `ShareDialog.kt`|A small form over the other app. It can save into any signed-in account.|
|Background pictures|`Scenes.kt`, `res/drawable/scene_*.xml`, `res/values*/scenes.xml`|One vector each. Its colors have names, with one value by day and one by night, and the color of the note shows in between.|
|Themes and type|`Theme.kt`, `BoardContext.kt`, `Fonts.kt`, `res/values/*_theme.xml`|Dynamic colors where the device has them. Google Sans comes from Google Play's font provider; without it the bundled open-source version stands in.|

Two Kotlin helpers carry the views' part of the theme: `boardContext()` dresses a context with
Keep's theme, and `BoardFactory` has layouts inflate the classes that Keep's do.

## Large screens and several windows

Resources decide how a window is laid out, by its width and by the smallest width of the device. The
code asks for the answers by name:

|Resource|Where|What it does|
|---|---|---|
|`board_beside_note`|From 600 dp of smallest and 840 dp of available width|The open note has a pane beside the board|
|`editor_popups`|From 600 dp of smallest width|Popups in place of the sheets of an open note|
|`screens_framed`|From 600 dp of smallest width, in landscape|Labels and people come in a column over a veil|
|`account_menu`|The same as popups|The page of the accounts is a card|

- `NoteStage` is what the open note is on. `CoverStage` has it grow out of its card over the board,
  `PaneStage` has it beside the board.
- `TwoPanes` lays the two out and moves the divider between them. `Divider` knows where that belongs
  and keeps what the user has chosen.
- With two panes "the note" is no longer the only thing on screen. What a menu or a dialog is about is
  kept with it (`subject` and `byNote` in `MainActivity.kt`), never looked up from the open note.
- `NoteWindow` has every window of the app hear what another one has saved, and sees to it that a note
  is open in one of them only.

## Widgets and other ways in

A widget is drawn by the launcher from a description (`RemoteViews`) that the app hands over.
`Widgets.kt` makes it for every size the launcher names, `WidgetRows.kt` makes the rows of its list,
and `WidgetSetup.kt` asks what it is to show. The choice is stored for each widget on the device and
names the account, so a widget stays with its account when the app goes on with another one.

- `Widgets.refreshSoon` is called wherever notes change. It draws only the widgets for which
  something did.
- The launcher uses the same row again for another note, so a row sets everything it can differ in.
- What the launcher shows before a widget has its rows comes from the same layouts, filled with
  sample notes.
- Many of the calls exist from Android 12 on. Below that the layouts in `res/layout` and the styles
  in `res/values/widget_theme.xml` do without them.

`Integrations.kt` has the addresses that lead into the app: from widgets, from the shortcuts of the
icon (`res/xml/shortcuts.xml`), from reminders and from links. An address names the account as well.
One that leads to a single note opens it alone in the window (`NoteAlone`), without a board under it:
Back returns to where the user came from, and the arrow at the top leads to the board.

`Requests.kt` answers other apps that ask for a new note, a new list or a search. It has no screen of
its own. A note that would begin with words of the other app goes to `ShareActivity`, where the user
decides whether to keep it.

## Accounts and the session

`Account` stands for one user on one server. It checks the address before it attaches cookies
to a request, and OkHttp follows no redirects. The session is stored under a key that stays in
the Android Keystore; passwords are not stored at all. A lost key means signing in again.
Several accounts can be signed in at a time. Each has a database, a folder and preferences of
its own, named after the server and the user.

Notes and files rely on the app's sandbox and have no encryption of their own. Do not put
server secrets in the app or write request bodies to the log.

## Notes on the device

`Store` is the database of one account. All of the app shares one connection to it through
`Store.of`: when every part opened the file for itself, two of them could set it up at once
and the app closed. The write-ahead log lets a reminder be read while a sync writes.

Every change goes to the database first, together with the state the server had before it. The
screen shows the database, never an answer of the server. `Sync.kt` sends what changed and
takes in the rest; [Offline behavior](OFFLINE.md) has the rules. A `WorkManager` job does this
in the background for every account, and a socket brings news while the app is open.

Attachments wait in a queue of their own (`Attachments.kt`), with their files next to the ones
that came from the server. Drawing on a drawing that has yet to be sent changes the entry that
waits instead of adding another. Labels and drawings keep the id they were made with on the
device; the table `ids` says which one the server gave them.

## Reminders

Keep leaves its reminders to Google Calendar. `Alarms.kt` does the same work here, by the same
rules. An exact alarm wakes the app for the earliest reminder of all accounts, also while the
device sleeps. The notification names the account and offers "Mark completed" and
"Reschedule". It comes back every day until somebody has seen it, for up to 14 days. Restarts
and updates of the app show it again without a sound.

`Reminders.kt` holds the rules about when a reminder is due, done or put off, and `Repeat.kt`
those about recurrence. Neither needs Android, so unit tests cover them.

From Android 13 on, `USE_EXACT_ALARM` is reserved for apps that remind of dates. OpenKeep is
one and is not distributed through Google Play, whose policy asks for a review of that
permission. Android 12 uses `SCHEDULE_EXACT_ALARM`, which the user can take back; reminders
are then up to some minutes late.

## Server and releases

The API is the one the Web app uses; see [API](API.md). Access control stays on the server.

CI compiles and tests without any credentials. The release job builds the version that
semantic-release has just set, with the signing key outside the checkout. See
[release operations](RELEASE.md).
