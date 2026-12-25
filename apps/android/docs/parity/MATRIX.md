# What Keep has, and how much of it OpenKeep has

Every feature, menu and entry point of Google Keep for Android 5.26.501.02.90, and where
OpenKeep stands. [PARITY.md](../PARITY.md) explains each difference and the
[validation report](V3-REPORT.md) has the numbers.

- **State.** *Same*: no difference is known except those in PARITY.md. *Own*: it differs on
  purpose. *Partly* and *missing* mean what they say. *Not needed*: it belongs to Google's
  services or to a kind of device that OpenKeep does not serve.
- **Compared.** *Pixels*: whole screens of both apps, pixel by pixel. *Values*: positions,
  sizes, times or texts, read from both. *Read*: from Keep's code and resources only. *No*: not
  yet.
- **Tested.** *Automated*: by the tests in this repository. *By hand*: in the emulator.

## The board

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Grid|Same|Pixels|Automated||
|Single column|Same|Pixels|By hand||
|Search and its tiles|Same|Pixels|Automated|Things come from OpenKeep's own list of words|
|Drawer|Same|Pixels|Automated|One group more: "OpenKeep extras"|
|Account picture, its page, the swipe over it|Same|Pixels|Automated|With several accounts read from Keep only|
|Selection|Same|Pixels|Automated||
|Snackbar with Undo|Same|Pixels|Automated||
|Loading|Same|Values|By hand||
|Empty screens|Same|Pixels|By hand||
|"+" button and its menu|Same|Pixels|Automated||
|Dragging a note|Same|Values|By hand||
|Swiping a note away|Same|Values|Automated||
|Scroll bar|Same|Pixels|By hand||
|Menus, dialogs and sheets|Same|Pixels|By hand||
|Tips of the buttons|Same|Pixels|By hand||

## Notes

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Create and edit|Same|Pixels|Automated||
|Saving by itself|Same|Values|Automated|Two seconds after the last letter|
|Pin and unpin|Same|Pixels|By hand||
|Archive and unarchive|Same|Pixels|Automated||
|Delete, restore, delete forever|Same|Pixels|Automated|The time in the trash is the server's|
|Empty the trash|Same|Pixels|By hand||
|Make a copy|Same|Values|By hand|Needs a connection if there are attachments|
|Order by hand|Same|Values|Automated||
|Sort by date|Same|Pixels|Automated||
|Copy to Google Docs|Same|Values|By hand|Needs a Google account linked on the server|
|Version history|Own|No|By hand|An extra; Keep has it on the web only|
|Templates|Own|No|By hand|An extra|

## The open note

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Title and text|Same|Pixels|Automated||
|Clearing the title with one touch|Same|Pixels|Automated||
|Bold, italic, underline, headings|Same|Pixels|Automated||
|Lists typed in a text|Same|Values|Automated||
|Checkboxes, levels, moving items|Same|Values|Automated||
|Checked items|Same|Pixels|Automated||
|Links and their cards|Same|Values|Automated|A card swiped away stays hidden on this device only|
|Suggestions for items|Same|Values|By hand|No grocery items: those come from Google|
|Find in note|Same|Pixels|Automated||
|Undo and redo|Same|Values|Automated|The title is no part of it, as in Keep|
|Hardware keyboard: shortcuts and where the focus is|Same|Pixels|Automated||
|Colors and backgrounds|Same|Pixels|Automated|The pictures are OpenKeep's own|
|Snoozed, passed and completed reminders|Same|Pixels|Automated||

## Pictures, recordings and drawings

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Camera and photo picker|Same|Values|By hand||
|Pictures in a note|Same|Pixels|Automated||
|Viewer with zoom|Same|Pixels|By hand||
|Pasting and dragging pictures|Same|Values|By hand||
|Text in a picture|Same|Values|By hand|Read by the server|
|Recordings|Same|Pixels|By hand||
|Transcription|Own|No|By hand|Done by the server, if it has the engine|
|Drawing: pen, marker, highlighter|Same|Pixels|Automated|Edges differ by single pixels|
|Drawing: eraser, selection, grid, sizes|Same|Pixels|Automated||
|Handwriting recognition|Missing|Read|No||
|Files|Own|No|By hand|An extra|
|Summary and title suggestions|Own|No|By hand|An extra, if the server has it|

## Labels, reminders and settings

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Labels: make, rename, delete, choose|Same|Pixels|Automated||
|Reminder dialogs and rules|Same|Pixels|Automated||
|Reminder notifications|Same|Values|Automated|Keep leaves them to Google Calendar|
|Sync with Google Tasks|Same|No|Automated|Done by the server|
|Settings|Same|Pixels|Automated||
|Theme: light, dark, device|Same|Pixels|Automated||
|Things (Food, Travel and so on)|Own|Values|Automated|By words; Keep uses a model|

## Sharing

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Collaborators: add, remove, leave|Same|Pixels|Automated|Suggestions come from other notes, not from the phone's contacts|
|Sharing to read only|Own|No|Automated|An extra|
|Changes made elsewhere|Same|No|Automated||
|The same note changed in two places|Same|Values|Automated|Joined without a question, see [the rules](../OFFLINE.md#when-a-note-changed-on-both-sides)|
|Send|Same|Pixels|Automated||
|Saving what other apps share|Same|Pixels|Automated|Text, links, pictures, a recording|

## Android

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Widget: collection of notes|Same|Pixels|Automated||
|Widget: single note|Same|Pixels|Automated||
|Widget: quick capture|Same|Pixels|Automated||
|Setting up a widget|Same|Pixels|Automated||
|Shortcuts of the app icon|Same|Pixels|By hand||
|A note opened from a widget, a shortcut or a link|Same|Values|Automated|Alone in its window; Back leaves the app|
|Links to a note|Same|Values|By hand|`openkeep://note/…` in place of keep.google.com|
|A new note, a new list or a search that another app asks for|Same|Pixels|Automated||
|Turning the device|Same|Pixels|Automated||
|Split screen|Same|Values|By hand||
|Two panes on tablets, with a divider to drag|Same|Pixels|Automated||
|Popups in place of sheets, screens in a column|Same|Pixels|Automated|Where the screen is large|
|A note in a window of its own|Same|Values|Automated|In no more than one window at a time|
|From right to left|Same|Values|Automated|The languages of the app are read from left to right|
|Back, also by gesture|Same|Pixels|Automated||
|Gestures or three buttons|Same|Pixels|By hand||
|Dynamic colors and contrast|Same|Pixels|Automated||
|Screen readers|Same|Values|By hand|Texts compared; not every screen was heard|
|Vibration|Same|Read|No|Emulators do not vibrate|
|Permissions|Same|Values|By hand||
|Launch screen|Own|Values|By hand|OpenKeep's lightbulb|
|Notes on the lock screen|Missing|Read|No|Only some devices offer them|

## Account and offline data

|Feature|State|Compared|Tested|Remark|
|---|---|---|---|---|
|Several accounts, kept apart|Same|Values|Automated||
|Renewing a session|Own|No|Automated||
|Notes, labels and settings offline|Same|Values|Automated||
|Pictures and drawings offline|Same|Values|Automated||
|Recordings and files offline|Same|No|By hand|Queued like pictures|
|Search offline|Same|Values|Automated||
|Trying again after a failure|Same|Values|Automated||
|Restart of the app or the device|Same|Values|Automated||

## Screens that only OpenKeep has

They have nothing to be compared with. They use Keep's fonts, colors, shapes and dialogs.

|Screen|Tested|
|---|---|
|Address of the server|Automated|
|Sign-in, new account, forgotten password, two-step code|Automated, two-step code by hand|
|Sign-in through the browser (passkeys, other providers)|Automated|
|Saved servers and accounts|Automated|
|"OpenKeep extras" in the drawer, in Settings and in a note|By hand|

## Keep's menus

|Menu|Actions|State|
|---|---|---|
|Header of the notes|Refresh, single or multiple columns, sort|Same|
|Header of other screens|Search, columns, rename label, delete label, empty trash|Same|
|Header on tablets|Two panes on or off|Same|
|Chosen notes|Pin, reminder, color, labels, archive, restore, delete, delete forever, copy, send, copy to Docs|Same|
|Chosen notes, on tablets and in split screen|Open in new window|Same|
|Chosen notes, hidden by Keep|Copy as Markdown, remove annotation|The first one is an extra of an open note|
|Open note|Pin, reminder, collaborator, archive|Same|
|Checked items|Hide checkboxes, uncheck all, delete|Same|
|Link card|Copy link, remove|Same|
|Picture viewer|Edit drawing, grab text, copy, send, delete|Same|
|Drawing|Undo, redo, grid, grab text, copy, send, delete|Same|

## Keep's entry points

What Keep's manifest declares, without the double entry each one has for its public name.

|Entry point|Purpose|State|
|---|---|---|
|`BrowseActivity`|The app itself; lists, drawings and searches that other apps ask for|Same|
|`VoiceActionActivity`|New notes that other apps ask for|Same|
|`ShareReceiverActivity`|Saves what other apps share|Same|
|`GalleryActivity`|Picture viewer|Same|
|`LinkResolverActivity`|Asks what to do with a link that is tapped|Same|
|`ShortcutResolverActivity`|Shortcuts of the app icon|Same|
|`MultiInstanceLauncherActivity`|A note in a window of its own|Same|
|`DocsExportService`|Copy to Google Docs|Done by the server|
|`KeepSyncAdapterService`, `ForegroundResyncActivity`|Sync|Same|
|`MemoryAppWidgetProvider`, `ListWidgetService`, `WidgetConfigureActivity`|Widget with a collection|Same|
|`SingleNoteWidget…`|Widget with one note|Same|
|`QuickAddWidgetProvider`, `QuickWidgetConfigureActivity`, `NoteTypePickerActivity`|Widget for quick capture|Same|
|`WidgetIntentResolverActivity`|Opens a note from a widget|Same|
|`SignInActivity`, `AccountChangeActivity`|Google account|Own: server and account|
|`AddToListActivity`|Google Assistant|Not needed|
|`WebUrlResolver…`, `SharingUrlResolverActivity`|Links to keep.google.com|Not needed|
|`KeepMessagingExtensionAppService`, `BubbleFileProvider`|Keep inside Google Messages|Not needed|
|`SystemLockscreen…`, `SystemLauncherActivity`, `SecureDrawing…`|Notes on the lock screen|Missing|
|`LockscreenOutOfBoxExperienceActivity`, `FloatingWindow…`|Their introductions|Missing|
|`RambleActivity`|Turns speech into a list|Not needed: it uses Gemini|
|`WelcomeActivity`, `RetailModeActivity`|Introduction; phones on display in shops|Not needed|
|`SystemMandatoryUpgradeActivity`, `PlayServicesUnavailableActivity`|Google's updates|Not needed|
|`KeepProviderImpl`, `AppIndexingUpdateReceiver`, `EnablerBroadcastReceiver`, `SourceEndpointService`|Internal; other Google apps|Not needed|

## The files that were examined

Static declarations can belong to features that Keep has switched off. The numbers come from
JADX, the evidence identifiers from the reverse-engineering tool.

|APK|Classes|Resources|Evidence|
|---|---:|---:|---|
|`base.apk`|21,559|2,282|`ev_0157e1175c797215952deed55b6558982148716b1fb460ef5e03f6b92931bad3`|
|`split_config.arm64_v8a.apk`|0|6|`ev_eaad9ff20deb2f247d6ffeb1e6189cb6e48d77d65716982b2d48c6c3e57f5a5e`|
|`split_config.pt.apk`|1|3|`ev_55a938234dd19a36945edeaebc64812186ab9020810ae9d2af6a920d96861336`|
|`split_config.xxhdpi.apk`|1|191|`ev_f36ba236c26834dbd434a746f8ce2c3c37ca97c646b6d6a107bf849ae1b464b9`|
