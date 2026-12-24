# OpenKeep Feature Catalog

The v1.0 scope: full parity with the Google Keep **web** app as researched in July 2026. Items marked *(divergence)* are deliberate differences, explained in [DECISIONS.md](DECISIONS.md). This file is the research catalog — what Keep does and what we target; a handful of items marked *(deferred in v1.0)* shipped later than the rest and are tracked in [PARITY.md](PARITY.md) under "Known deferrals".

## Notes

- Text notes with rich formatting. v1.0 shipped exactly Keep web's May-2025 set (**H1, H2, normal**, **bold**, *italic*, underline, clear formatting); post-1.0 it widened to what markdown expresses *(divergence)*: H1–H6, ~~strikethrough~~, `inline code`, code blocks, quotes, dividers, bullet/numbered lists, links and tables. Body only; the title is plain text.
- Simple tables *(divergence)*: the formatting bar inserts a 3×3 with a header row and, once the caret is in it, offers the row/column edits; pasted (or imported) GFM (`| a | b |` over `| --- |`) becomes the same grid; typing the pipes line by line stays text. Simple is the contract, not a stage — no merged cells, no column widths, no alignment, because a `|---|` row cannot carry them and every table has to survive the trip to `.md` and back. See DECISIONS #37.
- Markdown is the note's second language *(divergence)*: the syntax formats as you type it, pasted markdown converts, a note downloads as `.md`, and `.md` files (or a zipped vault) import back — see [ROADMAP.md](ROADMAP.md) §3.1 and DECISIONS #26.
- Autosave (debounced; flush on close/navigation and when the title or body loses focus). No explicit save button.
- Limits: body 20,000 characters, title 999, checklist item 1,000, 1,000 items per note. The editor stops there and says so, as Keep does; "Show checkboxes" and "Hide checkboxes" refuse a note that would not fit instead of cutting it.
- "Empty note discarded" when a composer/editor closes with no content.
- Edited timestamp in editor footer, with created-date tooltip on hover.
- Session-scoped Undo/Redo inside the editor (cleared when the editor closes), over the body, the title, the list items and the switch between text and list — Ctrl+Z / Ctrl+Y or the toolbar buttons. What another device wrote meanwhile is never taken back by it. Typing coalesces per field; adding, splitting, checking, indenting, reordering or deleting a row is one step each, and undoing a deleted row puts it back on the server.
- The composer is a whole note before it is one: its list can be ticked, indented and dragged, and its More menu copies, deletes and files it. Its Undo/Redo covers the body (TipTap) and also the switch between a note and a list and the list's rows: right after "New list" Undo is live and takes the composer back to "Take a note…", and Redo brings the list back (Keep, DECISIONS #73).
- Version history: markdown snapshots per editing session, ten at a time with "Load more", each under the name of who wrote it, download as `.md`; in-place restore keeps the formatting *(an OpenKeep extra)*.
- **What a card shows** (Keep): the first 400 characters or 14 lines of the text (1,200 characters in list view), ten rows of a list, and "…" where something was left out. Addresses and the note's own `#labels` are links. A note of pictures only, or of links only, is a card of just that.
- **Links in the words** (Keep): in the open note a click only places the caret and shows "Open link" (or "Go to label") under it; `Tab` and `Enter` open it from the keyboard.
- "Make a copy": copies content, color, labels, images; does **not** copy reminders, collaborators, or pin state.
- **Note links** *(divergence — OpenKeep extra)*: typing `[[` in the body opens a note picker and inserts a link to the chosen note, which opens in the same tab; the target shows a "Mentioned in N notes" panel listing the notes that link to it.
- **Word and character count** *(divergence — OpenKeep extra)*: the editor footer (the "More" sheet on phones) shows the body's words and characters; from 90% of the 20,000-character limit it turns into "used / 19,999" in red.

## Checklists

- Items with checkbox, drag handle, and **one** indent level (`Ctrl+]` / `Ctrl+[` or drag right; the first item can't be indented). An item and its sub-items are one block: ticking, dragging, moving or deleting the parent takes them along, and opening a sub-item opens its parent (DECISIONS #85).
- `Tab` goes on to the next control, as on Keep; with the OpenKeep extras it indents.
- Enter splits/creates items, and at the end of a parent starts a sub-item; pasting several lines makes a row of each; "+ List item" placeholder row; blank rows are kept.
- Two or more letters that a completed item starts with offer it under the caret: picking it brings it back.
- **Formatting inside items** (Keep): each item takes a block format for the whole item — Heading 1, Heading 2 or Normal text — and bold, italic and underline on any selection, from the "A" bar (editor and composer, in list mode too) or `Ctrl+B/I/U`, `Ctrl+Alt+1/2/0` and `Ctrl+\` (clear). A split keeps the marks on both halves; Enter at the end of a heading item starts a Normal one; indenting, moving and checking keep the formatting (a checked item stays a heading, struck through); cards and the public link draw it. The item's `text` stays its plain projection for search, the MCP and webhooks (DECISIONS #71).
- `Ctrl+O` / `Ctrl+P` walk to the next / previous item while typing; with `Shift` they move the item to the next / previous position (Keep's help: "Move list item to next/previous position").
- **Text and a checklist in one note** *(divergence — OpenKeep extra, DECISIONS #72)*: "Add checkboxes" puts a checklist under a note's text, "Add text" puts text above a list's checklist (editor and composer). Both halves save, sync, search, version, copy, merge, print and export; "Hide checkboxes" folds the items in after the text. With the extras off a note is text or a list, but an existing mixed note still shows and edits both halves.
- Checking an item moves it to a collapsible "N Completed items" section (per the "Move checked items to bottom of list" setting), with strikethrough. Its items can still be edited, and whether it is folded is remembered for each person.
- Uncheck all / Delete checked items (menu actions).
- Convert note ↔ list ("Show checkboxes" / "Hide checkboxes", `Ctrl+Shift+8`). List→text writes each item as its paragraph or heading with its marks and drops check state and indent; with checked items it first asks "Delete checked items" (Delete / Keep / ×). Text→list makes every paragraph or heading an unchecked item with its marks. It happens at once, and Undo brings back what was there, ticks included.
- Card summary shows "+ N completed items" under unchecked items.
- ~1,000 items per note.

## Organization

- **Pin**: PINNED / OTHERS uppercase section headers; pinned notes never mix with others.
- **One history of Undo on the board** (Keep): pinning, archiving, deleting and restoring, one note or many, say what they did ("2 notes archived") and can be undone from the message or with `Ctrl+Z`, and done again with `Ctrl+Y`, until the view changes. A note that is pinned, archived or restored goes to the top of where it lands.
- Deleting a shared note, or one whose reminder has a task in Google Tasks, asks first; someone else's note offers "Remove myself" instead.
- **Archive**: hides from main view; searchable; keeps labels and reminders; `e` shortcut.
- **Trash**: 7-day retention banner (the retention is the instance's `TRASH_RETENTION_DAYS`, 7 by default, and the banner states whatever it is), read-only notes while trashed, Restore / Delete forever / Empty trash; only the owner deletes for everyone.
- **Templates** *(divergence — Keep has none)*: "Save as template" in the note and card menus moves a note onto a Templates shelf, out of the board, the archive, search, reminders and the `[[` picker; the same menu item moves it back, and the trash still outranks the shelf. "Use template" makes an ordinary copy and opens it — from the composer, the mobile FAB or the template itself. The sidebar row and both entry points appear only once a template exists.
- **Protected notes** *(divergence — Keep has none)*: "Protect note" in the note and card menus hides a note's title, body, checklist and images and takes it out of search, leaving a "Protected note" card that still pins, colours and drags. Its reminder still fires and still reaches the calendar feed and Google Tasks, titled "Protected note" with none of its words. The words come back for 15 minutes once the session confirms the account password — or an optional 4-to-8-digit PIN set in Settings. Per-user like pin and colour, so protecting a shared note protects only my copy; the note's public link goes dark while it is on. **Hidden, not encrypted**: the server still reads the content, and so does the account's own export. Invisible to API tokens and therefore to the MCP server, which cannot be asked to retype a password.
- Manual drag reorder within sections — per-user, synced across devices (`Shift+J/K` keyboard equivalent).
- Grid ↔ list view toggle (`Ctrl+G`), persisted per user.
- **Sort notes** *(divergence — OpenKeep extra)*: manual (default), date edited, date created or title, from the top bar of Notes, Archive, a label and search; roams with the account. No sort rewrites the manual order, so drag works only in manual and switching back restores it. With the extras off the menu is gone and the manual order applies.
- **Delete all notes** *(divergence — OpenKeep extra)*: Settings → Danger zone, confirmed by typing a word. Notes I own go for good with their files, notes shared with me are left (with my reminders on them), and my labels go too.
- **Colors**: 12 swatches — Default, Coral, Peach, Sand, Mint, Sage, Fog, Storm, Dusk, Blossom, Clay, Chalk — with distinct light and dark palettes (see `packages/shared/src/constants/colors.ts`).
- **Backgrounds**: 9 illustrations (Groceries, Food, Music, Recipes, Notes, Places, Travel, Video, Celebration) — original artwork *(divergence: artwork is ours, themes match)*.
- Color/background are **per-user** on shared notes.

## Labels

- Max 100 per account, names of up to 50 typed characters; created/renamed/deleted in the "Edit labels" modal. Renaming one to a name that is taken offers to merge the two, and the page of a label follows its new name.
- **Sub-labels at any depth** *(divergence — OpenKeep extra)*: nest by dragging a row onto another in the "Edit labels" dialog
  (or with →/← on its drag handle), collapse a folder in the sidebar, and the state is remembered.
- The **path** identifies a label (`Work/Clients/ACME`), so names only have to be unique among
  siblings and `/` is reserved inside a name. Routes are `/label/Work/Clients/ACME`.
- A label view — and `label:` in search — always includes the sub-labels under it. Deleting a
  parent deletes its subtree; the notes themselves are kept.
- A to Z everywhere, as on Keep; with the OpenKeep extras the order is manual (drag or ↑/↓) within each level, and a label has a colour and an emoji.
- Multiple labels per note; chips on cards (with overflow "+N").
- `#` in the text, an item or the title opens Keep's label menu under the word (autocomplete,
  create-on-the-fly; typing a path creates the whole chain).
- Per-user on shared notes.

## Reminders *(divergence: native, classic Keep UX)*

Real Keep migrated reminders to Google Tasks (Oct 2025). OpenKeep implements the classic behavior:

- Presets: Morning 8:00 / Afternoon 13:00 / Evening 18:00 (times configurable in Settings) + "Pick date & time".
- "All day": a reminder for a day rather than for an hour of it. Its chip shows the date alone ("Tomorrow", "Dec 29"), it takes up the whole day in the calendars, and it rings at 9:00 AM of that day, as Google Tasks does. Snoozed to an hour, it becomes a reminder with a time.
- Date and time can be typed ("25/12", "9:30 pm") or picked; a new reminder starts three hours from now. A moment that has gone by cannot be saved.
- Recurrence: daily / weekly / monthly / yearly, or Keep's custom repeats — every N days, weeks on chosen weekdays, months by day, nth weekday or last day, years; without an end, for N times or until a date — said back in a sentence ("Repeats every 2 weeks on Monday. Occurs until Dec 23, 2027"). A rule starts on the first day it falls on (RFC 5545 under the hood).
- **Once it has rung** (Keep): the chip stays, dimmed, and the open note says "Sent Today, 8:00 AM" with a tick, "Mark task as complete.". Completing it strikes the chip through, or takes a repeating one to its next time. The Reminders page lists by time, the ones gone by first, and leaves out the completed ones.
- Reminders view in the sidebar; Keep's task chip on cards and in the note: "Task set for <when>" (visible "<when>", e.g. "Tomorrow, 8:00 AM") opens "Pick date & time" filled with the reminder, and so does the bell; the back arrow reaches the menu (with "Delete reminder" when the extras are on); its × ("Delete task for <the note>") deletes the reminder.
- Web Push + in-app notifications; snooze; cross-device dismissal. As Keep documents, a reminder notifies again 24 hours after its time — once, through the same channels, and only if nobody dismissed, completed, snoozed, changed or deleted it meanwhile.
- One reminder per (note, user); per-user on shared notes.
- **Reminders calendar** *(divergence — Keep has none; needs OpenKeep extras)*: a List / Calendar switch on the Reminders page opens a month grid (the choice is remembered in this browser). Week start, month and day names follow the language; today is marked; previous / next month and Today move around. Each day lists its reminders as time + title, with "+N more" to reveal a crowded day. Recurring reminders appear on every occurrence, one for the whole day ahead of the others and without a time, a snoozed one at its snoozed time, a completed one struck through. Times are shown in your time zone, whatever zone the reminder was set in. Read-only: an entry opens the note. Keyboard: arrows move between days, Home/End the week, PageUp/PageDown the month, Enter steps into a day's entries. On a phone the cells show dots and the chosen day's list sits under the grid. `GET /api/reminders/occurrences?from&to` serves the same data to tokens.

- **Reminders in Google Tasks** *(Keep's behavior, opt-in; only on an instance with a Google client)*: account menu → Google → "Save reminders in Google Tasks". Each reminder then also becomes a task in the person's "My Tasks" list, titled like Keep's ("<title> - <text>"), due on the reminder's day, with a link back to the note; changing, snoozing, completing or deleting the reminder updates the task, trashing, merging or leaving the note removes it and restoring the note brings it back. Deleting such a note asks whether to delete the task too ("Delete both" / "Delete note only"). The reminder menu says "Reminders are saved in Google Tasks". One-way: OpenKeep's reminder still fires the notification, and Google Tasks stores only the date, so the time stays in OpenKeep. A protected note's task says "Protected note" and nothing else.

## Sharing & collaboration

- Invite by email (registered instance users only; Keep-style "person not found" otherwise). With outbound mail configured, the person also gets Keep's "Note shared with you" email, in their language, with the note's title (or first line) and an "Open in OpenKeep" button; replying writes to the owner (DEPLOYMENT, "Sending email").
- A note just shared with you shows on your board under a dark "Shared from <owner>" band; opening it first asks Keep's "This note has been shared with you" — **Open note** accepts it (the band goes), **Delete note** takes it off your board only, × decides later. A link to the note asks the same.
- A collaborator who was removed and opens the note's link sees their board, as on Keep web (no "Request access").
- Two permission levels 🔀 (Keep has only the first): **Can edit** and **Can view**. View-only freezes the shared content — title, body, checklist items, attachments, note type, version restore — while the viewer keeps their own pin, colour, labels, reminder and board order. The owner changes the level of an existing member at any time and it takes effect live.
- Whoever can edit a note adds people to it and takes them off, as on Keep, up to 50 with the owner; nobody removes the owner. Permission levels, the public link and deleting the note for everyone are the owner's; a collaborator can leave.
- **Public read-only link** 🔀 (Keep has none): the owner mints one address per note — optionally expiring in 7 or 30 days — and anyone holding it opens `/s/<token>` with no account at all. The page carries only shared content (title, body or checklist, images, drawings, audio); labels, reminders, pin and every member's identity stay behind. Re-issuing replaces the address, revoking deletes it, and a trashed note goes dark until it is restored.
- **Per-user state on shared notes**: pin, archive, color/background, labels, reminders, manual order. Content (title/body/items/images) is shared.
- Near-real-time propagation (~1s) via WebSocket.
- "Enable sharing" setting: off = nobody can share with you, you cannot share, and your own notes gain nobody new; the Collaborators button says so and offers "Turn on sharing".

## Search

- Full-text over title + body + list items; English + Portuguese stemming-free word-prefix matching, accent-insensitive.
- Results come as Keep lists them: one section ordered by last edit, newest first, with pinned notes in line (no Pinned/Others split), then the archived matches under the board's "Archive" caption; the trash is not searched. A sort chosen in the OpenKeep extras still applies.
- **Words inside pictures** (Keep parity): every image is read by the instance's OCR engine in the background after it is uploaded (or imported, or emailed in), and its text joins the note's search — on the server and in the browser — so a note is found by a word only its photo holds. Deleting the picture takes its words out of the search. A recording's transcript (below) is searched the same way.
- Focusing the search box shows Keep's filter cards, each offering only what the notes carry: **Types** (Reminders, Lists, Images, Drawings, URLs, Audio — a tile only when a note has that kind of content), **Labels** in use, **People**, and **Colors** once any note has one (the default joins them as its own swatch). Keep's **Things** card (Books, Food, Movies, Music, Places, Travel, TV) groups notes by what they are about: OpenKeep classifies them on the client with per-language keyword lists (Portuguese, English, Spanish) rather than Google's models, so it is approximate, multi-label, and moves as soon as a note is added, edited or deleted. A card with more than a row of tiles has Keep's **More / Less** control. Each tile writes Keep's own address (`#search/list`, `#search/categories%253DFOOD`, `#search/tags%253D<label>`, `#search/color%253Dgreen`), and those addresses open the same filters; the box then says what it searches in ("Search within "Lists""). A note that a Things tile brings by mistake is taken out of it with "Remove from results". The Files type and the operators card are OpenKeep extras.
- Search operators typed in the box *(divergence — OpenKeep extra; without it they are words like any other)*: `label:`, `color:`, `has:`, `is:pinned|archived`, `before:`/`after:` and `-` to exclude; each one becomes a chip that removes itself from the query.
- **Saved searches** *(divergence — OpenKeep extra)*: "Save search" turns the search on screen (query, filter tiles and the People filter) into a sidebar shortcut; the same button removes it. Up to 20, synced across devices.
- Archived notes included, under the board's "ARCHIVE" caption ("ARQUIVADAS" in Portuguese); trashed excluded. Matched words are marked in Keep's #fdd663 yellow.
- The drawer keeps the page you searched from lit (Notes on a fresh load), and the view toggle waits until there are results, as on Keep.
- Live filtering as you type; "No matching results." empty state; `/` focuses search.
- **Search by meaning** *(divergence: OpenKeep AI extra — see "Built-in AI" below)*: with AI on, the free text also runs through the server's hybrid search, which fuses the word matches with the notes closest in meaning (reciprocal rank fusion), so "bathroom renovation" finds "Reforma do banheiro: azulejos, encanador" without a word in common. A line over the results says so; if the provider is down, the word matches stay and the line says that instead.

## Images & attachments

- Multiple images per note, in Keep's collage above the title; picked together, pasted, or dropped on a card, the open note or the composer; upload validation (magic bytes; 10 MB and 25 MP, Keep's own limits); server thumbnails; remove on hover, with Undo. An upload shows its progress, and one that did not get through "Upload failed." with "Retry".
- Audio attachments: Keep's player (play, a line to any point, the date, download, remove with Undo) and a small mark on the card, plus in-browser recording *(divergence — Keep records only on Android)* from the editor toolbar, the mobile "Add to note" sheet and the FAB, with a Stop/Discard bar and a 10-minute ceiling per take.
- **Grab image text** (Keep parity): the editor's More menu offers it on a note with a picture, between "Show checkboxes" and "Version history". It appends the text of every image on the note (oldest picture first, the stack's order) to the **end** of the body, one paragraph per line read — or one new item per line in a list — through the normal edit path, so it saves, syncs, lands in the version history and is undone with Ctrl+Z; text that would no longer fit the note leaves it as it is. A screen reader hears "Image text grabbed" and "New text added to the end"; the first time, Keep's blue band explains undo and redo ("You can undo and redo changes with Ctrl + Z and Ctrl + Y.", dismissed per account). A picture without text says so and inserts nothing; an engine failure says so too. The OCR engine is instance configuration (Tesseract, on in the Docker image): with none, the item is not offered.
- **Audio transcripts** *(divergence — an OpenKeep extra; Keep web shows none)*: with a transcription engine configured on the instance (any OpenAI-compatible `/v1/audio/transcriptions` server, e.g. whisper.cpp), every recording is transcribed in the background and its words are searchable. With OpenKeep extras on, "Show transcript" under the player reveals the words, "Transcribing…" while it runs, or the failure with "Try again"; editors can "Remove transcript" (it stays removed until they ask for it again).
- Any other file *(divergence — Keep carries images and audio only)*: PDF, Word/Excel/PowerPoint (both the OOXML and the legacy formats), OpenDocument, epub, zip and text files, up to 25 MB and 25 attachments per note. Attach from the editor toolbar or the mobile "Add to note" sheet; the note shows a download chip next to the link previews, and files ride along to the public link page and the export archive. The type is decided by the bytes (the extension only names which format inside the container), and downloads are always downloads — nothing is rendered on the app's own origin.

## Drawings

- Full-screen Keep-style drawing editor, with Keep's names and layout: Selection, Eraser (+ Clear Page), Calligraphy, Marker and Highlighter tools, each with a colour-and-size selector (7 colours and a chevron for the rest of the 28, 8 sizes), grid paper (Square / Dots / Rules / None), Undo / Redo, Fullscreen Mode (a floating 800×600 card and back), and More Options: New drawing / Export as image / Delete current drawing. A one-time tip ("Taking long notes? …") says the page grows as you reach the bottom.
- **A note's drawings are pages** (Keep): a bar at the foot goes from one to the next, adds one after it or deletes it, with Undo. `Escape` saves the drawing and closes the note too. A stylus takes over the ink, and fingers then move the paper. A drawing that comes near Keep's size limit says so and offers a new page.
- **The ink behaves like Keep's**: a stroke smooths out a trembling hand; the calligraphy pen swells with speed and thins in tight turns; the marker is even; the highlighter is a flat, translucent tip that darkens only where it crosses itself.
- Entry points: composer "New note with drawing", editor menu / mobile add sheet, FAB "Drawing"; tapping a drawing in the editor re-opens it with its strokes (vectors stored server-side next to the PNG render).
- The note shows the drawing as wide as its page, from its top to a little under the ink, without the grid; an untouched one is discarded ("Empty drawing discarded"). It is on the note at once, and is sent when there is a connection.
- **Selection Tool**: loop around strokes to pick them up (it takes only strokes the loop encloses whole), drag to move them, Delete to remove them (with extras a "Delete selection" button too); Escape lets the selection go.
- **Zoom and pan**: ctrl/⌘ + wheel zooms at the pointer, a bare wheel pans, two fingers pinch, and middle-drag grabs the paper. With extras a pill by the canvas shows the level with −/+/Fit to screen, Ctrl +/-/0 zoom, space-drag moves the paper and Ctrl+Z / Ctrl+Y undo and redo; without them zooming out stops at the page's width, as on Keep.
- **The page grows with the ink**: a stroke near the foot lengthens the paper, up to ten times its width (8,192px at most). With extras 🔀, holding the pen at the bottom edge rolls the paper up so the stroke keeps going.
- **Draw on a photo**: open the photo (click it in the editor) and press the pen in the viewer's bar ("Edit drawing"); with extras 🔀 the editor's picture also has a "Draw on image" shortcut. The drawing takes the photo's shape, the note then shows the annotated version in the photo's place, and the original stays attached so the ink can always be re-edited (delete the drawing and the photo comes back).
- **The picture viewer** (click a picture in the editor): announced "Showing viewer.", a dark veil, the picture at its natural size, a bar with × / the note's title ("Photo note" when untitled) / Print / Edit drawing, round previous and next arrows (← → too; they stop at the ends), and a − / reset / + zoom pill (also + − 0 and the wheel). Escape or × returns to the note. Each picture in the editor has "Remove image" at its bottom-right on hover or focus.

## Link previews

- URLs in the text and in the items get Keep's preview tile (picture, title, domain) under the card and at the end of the open note, three of them and then "+ N MORE". "Remove" (with Undo) or "Remove All" takes them off the note for good, and "Copy URL" copies one.
- Server fetch is SSRF-safe; the browser loads preview images directly.
- "Display rich link previews" setting.
- Notes imported from Takeout show the title Keep recorded for their links straight away (see Import / export).

## Multi-select

- Checkmark appears top-left of cards on hover or while the card holds the focus (the focused card shows its actions, as Keep's, and no ring; on a touch screen they too wait for the focus); marquee (rubber-band) selection with the mouse (either button, add-only — a plain background click clears); `Ctrl+A` selects all in view; `x` toggles the focused card.
- Selection top bar: "N selected" + Pin, Remind (one note; several with the extras), Color, Archive, More (Delete, Change labels, Make a copy, Copy to Google Docs as one Doc; Collaborator and Merge with the extras). What it does can be undone. Esc or another view exits. A label only some of the selection carries shows an indeterminate box; clicking it applies the label to all. Below `md` the Remind icon moves into the More menu (six 48px targets do not fit a 360px phone).
- In the Trash, the same marks, keys and marquee select trashed notes, and the selection bar offers Delete forever (confirmed first) and Restore, as Keep's does.
- Bulk Collaborator invites one person to every selected note I own — Keep has no bulk form of it.
- **Merge** *(divergence — OpenKeep extra)*: with two or more of my own notes selected, "Merge notes" folds them into the first one on the board (text, list items, labels, attachments copied); the others go to the trash, and the version history keeps the survivor's previous content. An attachment that cannot be copied fails the whole merge, leaving every note as it was.

## Keyboard shortcuts

Keep's map, as its `?` / `Ctrl+/` dialog lists it (same layout and wording): `j/k`, `Shift+J/K`, inside a list `Ctrl+O/P` (next/previous item while typing) and `Ctrl+Shift+O/P` (move the item), `c`, `l`, `/`, `Ctrl+A`, `?`/`Ctrl+/`, `@` (send feedback), `e`, `#`, `f`, `x`, `Ctrl+G`, `Esc`/`Ctrl+Enter`, `Ctrl+Shift+8`/`9`, `Ctrl+]`/`[`, `Ctrl+B/I/U`, `Ctrl+Alt+0/1/2`, `Ctrl+\` (clear formatting) and `Alt+F10`/`Ctrl+Alt+T` (focus the note's toolbar). The engine registry is `packages/shared/src/constants/shortcuts.ts`.

`Ctrl+Z` / `Ctrl+Y` undo and redo on the board. A key pressed in an open menu stays in it.

*(divergence — OpenKeep extras)* A list item can also hold focus without typing: `Esc` inside an item steps out of the field onto the item (the next `Esc` closes the note as usual), `n/p` walk the selection, `Shift+N/P` move it one slot inside its display group, and `Enter` puts the cursor back in the field. The arrow keys move between cards, `Ctrl+F` finds in the note, and the dialog lists these under "OpenKeep extras".

## Settings

- Add new items to the bottom · Move checked items to bottom of list · Display rich link previews · Enable dark theme · Reminder default times (morning/afternoon/evening) · Enable sharing.
- Protected notes: set / change / remove the unlock PIN (the account password authorizes it) and "Lock now" to close the reveal window early.
- Theme is per device, with "follow system" *(small enhancement)*.
- Accessibility *(OpenKeep addition, shown with extras on or off)*: "Reflow in narrow windows", per account and off by default. Keep's cards and composer are never narrower than 344px, so a window under 440px cuts their right side at its edge, and OpenKeep does the same until this is on; then they shrink with the window, down to 320px (WCAG 1.4.10). The phone layout (extras) always reflows.
- AI features *(OpenKeep extra, only on an instance with an AI provider)*: the per-account opt-in, off by default, which names the provider host before anything is sent.

## UI chrome

- Top bar: hamburger, logo, search box, Refresh, list/grid toggle, settings gear (Settings / Enable dark theme / Keyboard shortcuts / Send feedback → GitHub issues), account menu.
- Sidebar: rail ↔ expanded with Gmail-style hover slide-out; Notes, Reminders, labels, Edit labels, Archive, Trash.
- Composer: "Take a note…" + New list + New note with image; focused on load; click-away saves; "Empty note discarded".
- Editor modal over dimmed backdrop; undo snackbars bottom-left (archive/trash/color/etc. with Undo).
- Dark theme with the distinct muted note-color palette; responsive the way Keep web is (below 600px a 56px header, the drawer pinned to its rail, one column the page's width and the editor edge to edge; below a 796px header the search field folds into an icon). A phone layout of its own (search pill, create FAB, full-screen editor, bottom sheets, long-press selection) *(divergence — an OpenKeep extra)*.
- Roboto; Material Symbols icons.
- Installable app (PWA) *(divergence — Keep web has neither)*: the installed app offers **New note / New list / New drawing** shortcuts on its icon, and on Android it is a **share target** — text, a link or an image shared from another app becomes a new note (through the sign-in first when needed).

## Offline *(divergence — Keep web has no offline mode)*

- **By default, as Keep without a connection**: about three seconds after it drops "You’re offline. Some functionality may be unavailable." comes up, and the notes can be read, searched and opened but not changed. A server that does not answer counts the same, with "Can’t connect right now. Try again later." and "Reload". What was already on its way is sent when the connection is back.
- **With the OpenKeep extras** everything below can also be written offline.
- **Local-first**: each account keeps a copy of its notes, labels and settings in the browser (IndexedDB), so a reload or a new tab opens on the board — and search works — with no network or with the server down, in either mode.
- Everything the board does offline is kept and replayed in order on reconnect: creating, editing (list items, "Show checkboxes" and "Hide checkboxes" included), pinning, archiving, colouring, labelling, trashing, restoring and deleting notes, plus pictures, drawings, recordings and files, which show from the local copy until they upload (exactly once, even after a closed browser or an interrupted upload).
- Two devices editing the same note's text, one of them offline: as on Keep, the edits merge when it reconnects — changes to different parts both apply, and changes to the same part keep both texts, the later device's first. No dialog; each device's own version stays in **Version history**.
- A session that ends in the meantime ("You’ve been signed out.") loses nothing: what waits is sent after signing in to the same account.
- Signing out removes the account's local data from the browser (with a warning first if some of it has not synced); another account signing in on the same browser never sees it.

## Auth & account

- Email/password (Better Auth); optional Google/GitHub OAuth via env; sessions; password reset when SMTP configured (hidden otherwise).
- Single sign-on with any OpenID Connect provider (Authentik, Keycloak, Pocket ID): "Continue with <label>" on the login page, a linking policy for addresses that already have an account, and an option to close the password sign-up form *(OpenKeep extra; Keep has Google accounts only)*.
- Account → **Security** *(OpenKeep extra)*: passkeys (add, rename, remove; "Sign in with a passkey" on the login page) and 2-Step Verification with an authenticator app — turned on with the password and a confirming code, a challenge after the password at sign-in, "Don't ask again on this device", ten single-use backup codes (regenerated with the password), turned off with the password.

## Import / export

- **Google Takeout import**: upload the Keep zip; async job with progress; maps colors/labels/pins/archive/trash; idempotent re-import.
- **Who a Keep note was shared with** *(OpenKeep extra)*: Takeout's `sharees` are kept as information on the imported note — nobody is invited and nothing is sent. With OpenKeep extras on, the note's Share dialog lists "Shared in Keep with …" for the owner, who can share again with one person or with everyone (an ordinary collaborator add: editor by default, only for people who have an account here), or forget the list. The list rides along in the export (`notes.json` and the markdown front matter), and re-importing an archive fills it in on notes imported earlier.
- **Link previews from Takeout**: the title, description and picture Keep recorded for a link (`annotations`, `WEBLINK`) become that account's preview of the link at import, so the chips draw with no fetch; links without annotations are fetched live as before.
- **Markdown import** *(divergence)*: `.md` files upload directly, or a zipped vault (Obsidian, Joplin, a folder of notes) goes through the same archive job — front matter restores labels/color/pin, a file of `- [ ]` items becomes a checklist (prose followed by task items, a mixed note), item formatting reads back from `**bold**`, `*italic*`, `<u>underline</u>` and a `# ` / `## ` heading marker after the box in files OpenKeep marked with `item_format: markdown` (older exports and other apps' tasks keep their text exactly as written), and re-importing an unchanged file is a no-op.
- JSON export of all your data (+ attachment files) as a zip.
- **Print / "Save as PDF"** *(divergence)*: "Print" in the note and card menus prints a purpose-built sheet — title, images, body or checklist, labels and the edited stamp — with the app itself hidden; the browser's own dialog handles paper or PDF, and names the file after the note.

## AI integration (MCP) *(divergence: OpenKeep addition — real Keep has no API)*

- Full [MCP](MCP.md) server: 61 tools covering everything a token can reach — notes (merge and empty included), checklists, labels, reminders (with recurrence) and the calendar feed, search, versions, collaborators and the public link, attachments of every kind plus drawings authored from stroke vectors, settings and storage usage, import/export — plus note resources and two prompts.
- **Personal access tokens** (`okp_…`), managed in Settings → API tokens: shown once, sha256-at-rest, optional expiration, 10 per account, revocable; token management is session-only.
- Two transports: Streamable HTTP mounted at `/api/mcp` (same container) and a stdio binary (`packages/mcp`) for local clients; stdio adds local-file tools (Takeout import, export download).
- AI mutations ride the normal REST layer and fan out over WebSocket — edits appear live in open tabs, attributed to the token's client id.
- **Browser extension** (`apps/extension`, [EXTENSION.md](EXTENSION.md)): a Manifest V3 clipper for Chromium browsers (and a Firefox build) that saves the page you are on, or the selected text, as a note — title, source link, quote, your own text and an existing label — from the toolbar popup, a context-menu item or `Alt+Shift+K`, then links to the note in your instance. Authenticates with a personal access token, reaches only the one origin you grant, and has no telemetry.
- **Outgoing webhooks** *(divergence)*, in Settings → Webhooks: up to 5 endpoints per account, each subscribed to any of seven note-level events, delivered as a signed POST (`X-OpenKeep-Signature`, HMAC-SHA256 over timestamp + body) carrying the note itself. Queued with exponential backoff, testable from the dialog, and session-only to manage — this is the hook for n8n, Zapier and Home Assistant.

## Create a note by email *(divergence — an OpenKeep extra; Keep has none)*

- Account menu → **Email to note** (with OpenKeep extras on, and only on an instance whose operator set up a receiver — [DEPLOYMENT.md](DEPLOYMENT.md#receiving-email-create-a-note-by-email)): turn on a secret address `notes+<token>@<domain>`, copy it (masked until shown), generate a new one (the old stops working at once) or turn it off.
- The subject becomes the title; the `text/plain` body (or, failing that, the sanitized HTML) becomes the text; attached photos become note images within the account's storage quota. The note arrives live on open boards and fires the `note.created` webhook like any other.
- **Allowed senders**: only email whose `From` is on the account's list (its own address to begin with, up to 10) is kept; everything else is refused. `From` can be forged, so the address is a secret and an operator can require a trusted relay's `dmarc=pass`.
- A retried delivery never makes a second note (Message-ID, per account).

## Google integrations *(only on an instance with a Google client)*

- **Copy to Google Docs**, in the note editor's and the card's More menu, where Keep has it: "Copying to Google Docs", then "Copied to Google Docs" with "Open Doc". The Doc is named after the note and holds its pictures, an empty line, the title as a bold heading, then the body (a checklist as ☐/☑ lines, done items struck through); labels stay behind. Several selected notes make one Doc, in the board's order. The first use asks Google for access to the files OpenKeep creates (`drive.file`, never the rest of Drive) and finishes the copy on the way back.
- **Reminders in Google Tasks** (see Reminders).
- Account menu → **Google**: the connection's state, the Tasks switch, "Connect again" when Google stopped accepting the grant, and "Disconnect Google", which revokes OpenKeep's access at Google. Each permission is asked for the first time the feature that needs it is used. Connecting uses the Google account with the same email as the OpenKeep account.

## Built-in AI *(divergence: OpenKeep extras — off unless the instance configures a provider, the account turns on OpenKeep extras, and it opts in)*

Keep's Gemini features belong to its Android app and to Workspace accounts; a regular account on keep.google.com has none of this, so with extras off OpenKeep shows none of it either and makes no AI request at all. The instance brings its own provider: any OpenAI-compatible endpoint (Ollama, OpenAI, vLLM, LM Studio, …) for embeddings and chat, or Anthropic's Messages API for chat ([DEPLOYMENT.md](DEPLOYMENT.md#ai-features)).

- **Opt-in** in Settings → AI features: off by default, names the provider host(s), applies at once; turning it off deletes the account's stored note vectors. Protected notes are never sent, whoever protected them.
- **Search by meaning** (see Search): one embedding per note — title, body, list items and the words read from its pictures and recordings — refreshed by a debounced background job after edits and by a 10-minute sweep, deleted with the note; a shared note is found by every member who opted in, provided its owner did; nobody else's notes ever take part.
- **Label suggestions**: an open note with no label shows up to three of the account's own labels as chips ("Suggested labels"), from the labelled notes nearest in meaning — tap to file, ✕ to dismiss; a note closed from the composer gets its best match as an "Add label …?" snackbar. Nothing is suggested below a similarity threshold.
- **Summarize note / Suggest a title**: in the note's More menu for notes of 200+ characters, for anyone who can edit; a review dialog shows the result (Cancel aborts the request), and applying it is an ordinary edit — the editor's undo takes it back, version history and collaborators see it like typing.
- **Help me create a list**: a button in the composer turns a sentence ("packing for a weekend at the beach") into a draft checklist — title and items — that is edited like any list, kept by closing the composer or thrown away with Discard.
- Failures are said plainly (provider down, too slow, too many requests: 20 a minute per account by default); every call has a deadline, retries with backoff, and can be cancelled.

## Production readiness

- Docker Compose (app + Postgres 18), migrations on boot, seed script, `/api/healthz` + `/api/readyz`, structured logs, rate limiting, security headers/CSP, OpenAPI docs, backup guidance.

## Post-1.0 roadmap

Native `display: grid-lanes` masonry when cross-browser (used where supported since 2026-12-19, JS fallback).

## Out of scope

Google Calendar, the Google apps side panel and "Save to Keep" in Docs and Slides, Assistant (and the reminders it makes outside any note) and Gemini on mobile, Google Groups and Family groups as collaborators, location reminders (Keep web offers no place option: reminder menu observed 2026-12-19; the Help Center lists only time and recurring reminders), native mobile apps, an end-to-end encrypted vault, math in notes, Keep enterprise API compatibility. Copy to Google Docs and reminders in Google Tasks are *not* here: they ship (see "Google integrations"). Reasons and evidence: [ROADMAP.md](ROADMAP.md) §4; matrix rows REM-03, SHARE-03, SHARE-05, GOOG-06 and GOOG-07.
