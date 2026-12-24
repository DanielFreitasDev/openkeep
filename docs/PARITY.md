# Keep Parity Checklist

Side-by-side verification against keep.google.com. Updated at the end of every milestone.

> **December 2026 re-baseline.** Keep web has moved on since v1 (Google Sans
> type, new toolbars and menus, reminders handed to Google Tasks), and OpenKeep
> is being measured against it again, pixel by pixel and flow by flow. The
> per-behavior verdicts — with evidence, files and tests — are in
> [parity/MATRIX.md](parity/MATRIX.md); the method and batch log in
> [KEEP-WEB-PROGRESS.md](KEEP-WEB-PROGRESS.md). OpenKeep-only features (🔀
> below) now stay out of the default experience behind the per-account
> **OpenKeep extras** switch in the account menu. The table below is the v1
> history and is kept as written.

> **Narrow windows (December 2026).** Below 768px OpenKeep used to switch to a
> layout modeled on Keep's Android app (DECISIONS #23). Keep web has no such
> layout: it squeezes its own, so that is now the default (DECISIONS #41), and
> the phone layout is an OpenKeep extra. A card and the composer are never
> narrower than 344px, so in a window under 440px their right side is cut at
> the edge; the page does not scroll sideways, and only the focus brings what
> is cut off into view. OpenKeep does the same by default (NARROW-08, DECISIONS
> #87; the reading of 2026-12-19, a 440px page that scrolls sideways, was
> wrong). The account setting Settings > Accessibility > "Reflow in narrow
> windows" lets the notes shrink with the window instead, down to 320px (WCAG
> 1.4.10), with extras on or off, and the phone layout always reflows.
> Deliberate differences:
> - That option, and the viewport meta, which does not copy Keep's
>   `maximum-scale=2.0`, so pinch zoom stays unlimited.
> - Keep sizes its narrow column from the window, scrollbar included, and
>   OpenKeep from the page, which differs only where the scrollbar takes room
>   (desktop browsers).
> - Under 600px Keep reckons the top of an open note while it is still 600px
>   wide, so the note opens 9px lower and moves at its first change; here it
>   opens where it stays (NARROW-07).
> - Over a toolbar of two rows Keep's formatting bar covers the first one; here
>   it stays above the buttons (FMT-01).

> **Cards and accessibility (December 2026).** The note card now has Keep's
> structure: no single control, the card itself first in the Tab order (an open
> control stretched over it), then select, pin, the item checkboxes, the
> completed-items toggle and the toolbar (MATRIX CARD-06/07). As on Keep, a
> card draws no focus ring: while it holds the focus it shows its select
> mark, pin and toolbar, and on a touch screen they wait for that focus too
> (CARD-09, CARD-10, measured December 2026). Deliberate deviations, all for
> WCAG 2.2 AA and none visible with a mouse on a default note: secondary text
> and the completed-item fade are a step stronger on the note colors where
> Keep's fall under 4.5:1 (CARD-11); pictures have a text alternative, every
> view a hidden h1, and checklist boxes a 24px target (CARD-12, A11Y-01..04). Where the browser has `display: grid-lanes` the board
> uses it, at the same positions (GRID-06).

> **Measured visual audit (December 2026, phase 2).** A side-by-side capture of
> both apps with the same tools (boxes, styles, pixels, tooltips, animation
> timelines) drove a round of fixes: the page name in the header on Archive,
> Reminders, Trash and label pages; Keep's "Label note" panel, opened where the
> card's menu was; the editor's palette anchor; the dark list tip, search field,
> drawer hover and text buttons; the drawer's lit page under an open note;
> "(Owner)" and the Trash banner in Roboto's real italic; untitled list cards;
> the search field's width while typing and no spell check; menu fade-in;
> the editor fading the note in; Keep's tooltip placement and the Google bar's
> slower tips (MATRIX SHELL-11, SHELL-12, LAB-03, PAL-06, DARK-06, MENU-03,
> EDIT-10, TIP-01, TIP-02). Deliberate deviations and residuals kept, each
> with its reason:
> - The reminder box and the menus of an open note sit on whole pixels (Base UI
>   rounds them); Keep's keep the anchor's fraction, 0.12px lower at 1440
>   (REM-01).
> - The composer's and the editor's shadows are drawn on the bordered box
>   itself; Keep splits them into two layers. The difference is at Keep's own
>   capture-to-capture noise (≤2 levels) except a handful of corner pixels
>   (COMP-01, EDIT-10).

> **Reminder chip, shared notes and Google (December 2026).** Measured on
> keep.google.com with two accounts, sharing both ways, and matched: the
> reminder chip's 30px pill on cards, in the composer and in the open note's
> "Edited" row (REM-02); the "Shared from" band, the shared card's 180px and
> its people's discs, and the "This note has been shared with you" question
> (SHARE-02); the share email's template and language rule (SHARE-04); the
> Copy to Google Docs snackbars, "Copy to Google Docs failed" included
> (GOOG-02). Unavoidable deviations, each with its reason:
> - The chip's task icon is Google Tasks' own art; OpenKeep draws Material's
>   filled check circle at its size, place and 54% (brand, REM-02).
> - The owner's avatar on the band and on the card is their Google photo;
>   OpenKeep has no profile photos and shows the initial (brand, SHARE-02).
> - Keep draws the band's words greyscale or subpixel depending on its own
>   compositing: greyscale on the English account's board, subpixel on the
>   Portuguese one's on 2026-12-19. OpenKeep puts the band on its own layer and
>   draws them greyscale everywhere (SHARE-02).
> - The share email says OpenKeep and shows its icon where Keep says Google
>   Keep and shows Google's logo; it comes from the instance's `SMTP_FROM`
>   rather than Google's no-reply address; and it names the owner by their one
>   display name where Keep writes the Google account's given name (brand and
>   data model, SHARE-04).
> - Google Tasks: the public Tasks API stores a due date without a time of
>   day, so the task shows the day only while OpenKeep keeps the time and
>   notifies at it; and it cannot attach the link chip Keep's own tasks carry,
>   so the note's link goes in the task's notes. Completing the task in Google
>   does not finish the reminder (one-way). Integration (GOOG-03).

> **Pictures, drawing and the viewer (December 2026).** Measured on
> keep.google.com and matched: "Grab image text" (also on a drawing), Keep's
> messages and its offline grab from text already read, the one-time
> undo/redo band, the "Remove image" control, the drawing toolbar's glyphs and
> the long-notes tip, a drawing over a photo replacing it, and the viewer with
> the note still painted under its veil (MATRIX MEDIA-01..08, DRAW-01..07,
> VIEW-01). The ink is Keep's too: how a stroke trails the hand, how the pen
> swells with speed, and the highlighter's flat, translucent tip (DRAW-07).
> Unavoidable differences kept, each with its reason:
> - The drawing tools' icons (selection, eraser, pen, marker, highlighter) are
>   Google's own ink art. OpenKeep draws the eraser, the pen and the highlighter
>   with Material Symbols ink glyphs (Apache 2.0) and the selection and the
>   marker with plain shapes of its own, all in Keep's two-tone scheme. 0 to 50
>   pixels per 40×39 button differ by more than 40/255 (DRAW-01); every other
>   toolbar glyph is Keep's.
> - A resting ink tool is faded to 56.6%, not Keep's 54%: at 54% its body is
>   #999999 on white, under the 3:1 a control's glyph needs (WCAG 1.4.11).
> - The viewer's bar and zoom glyphs come from the weight-700 Material Symbols
>   set OpenKeep ships; Keep's are lighter (VIEW-01, 80 pill pixels above
>   40/255).
> - Keep's viewer is not translated: its controls say "Showing viewer.",
>   "Close", "Print", "Zoom in"… in Portuguese and Spanish too, and OpenKeep
>   says the same.

> **The rest of Keep's behavior (22–23 December 2026).** The rules were read in
> the script and the style sheet Keep's page is served with, tried on two
> accounts, and matched in the default experience: what a card shows of its
> note, its pictures, chips and link previews (MATRIX CARD-03, CARD-13..17); the
> open note, its title, its links and the `#` menu (OPEN-01..03, TITLE-01,
> LINK-01, LINK-02); lists as trees of two levels, in the composer too
> (LIST-02..08, COMP-06, COMP-07); conversions at once and with Undo (CONV-05,
> CONV-06); what happens to whole notes, with its order, messages, questions and
> one history of Undo (BOARD-01..03); labels (LAB-01..06); the reminder picker,
> its repeats and what follows once it has rung (REM-05..08); who may share,
> and the collaborators in the place of the note itself (SHARE-07, SHARE-08);
> pictures dropped and pasted, uploads and recordings (PIC-01..03, AUD-01); a
> note's drawings as pages (DRAW-08); version history (HIST-02); when a tip
> shows (ONB-02..04); where the keyboard's focus goes, in the search field, the
> toolbars and the composer, and how a control shows it (SRCH-14, KEY-06,
> COMP-08, FMT-03, A11Y-06); and reading without a connection (OFF-01..11).
> Deliberate differences, each with its reason:
> - Writing without a connection, operators and chips in the search box, Tab to
>   indent and the other keys Keep does not have are extras (EXT-12..14).
> - Contrast and keyboard (WCAG 2.2 AA): a darker blue for links on five note
>   colors, a link's bubble that lets Tab go on after one pass, named fields,
>   focus rings and a keyboard grid in the reminder picker, a slider for
>   recordings, "Retry" a step darker (LINK-01, REM-05, REM-06, AUD-01, PIC-03);
>   a darker focus ring round the faintest buttons, one on the boxes in Settings
>   and on "Remove image" where Keep shows none, and no Tab stop where no key
>   does anything (A11Y-06, KEY-06).
> - Work is not thrown away where Keep drops it: a drawing left by closing the
>   tab is kept, and an upload that failed goes on trying (DRAW-02, PIC-03).
> - What is Google's stays Google's: only people with an account on the instance
>   can be added to a note, there is no tile for handwriting, previews load from
>   the site itself rather than from a Google proxy, and the tips about Google
>   Tasks, family groups, Keep's apps and its Chrome extension are left out
>   (SHARE-03, SRCH-01, CARD-17, ONB-04). So are reporting a note for abuse and
>   asking its owner for access again (SHARE-06).
> - Small ones: "…" only where something was left out (CARD-03); the menu at the
>   caret opens over it when there is no room below (LINK-02); a card says why it
>   was not converted (CONV-06); WebP pictures are taken, and every card takes a
>   dropped file (PIC-01, PIC-02); one author per version (HIST-02); a notice in
>   the page when a reminder goes by (REM-08); a moved card's place counted from
>   one (KEY-05); a label's new name saved when its field loses the focus
>   (LAB-01); the search field comes down once its × has gone back to Notes
>   (SRCH-14); the formatting bar stays with its button after a tick on the row
>   that has the caret (FMT-03); the notice of a new version stays until it is
>   answered; a drawing edited past its limit on two devices is not split in two
>   with "Drawing duplicated due to size limit" (DRAW-08 stops the ink before).
> - Known limits: a browser that crashes (not one that is closed) can lose the last
>   400 ms typed in a list, and "Delete all notes", an extra, leaves the notes'
>   tasks in Google Tasks.

Legend: ✅ verified parity · 🚧 in progress · ⬜ not started · 🔀 deliberate divergence (see DECISIONS.md)

| Area | Keep web behavior | Status | Milestone |
|---|---|---|---|
| Monorepo, CI, dev stack | — (infrastructure) | ✅ | M0 |
| Email/password auth | Google account | ✅ 🔀 self-hosted auth (Better Auth; optional Google/GitHub OAuth) | M1 |
| Top bar (hamburger, logo, search, refresh, view toggle, gear, account) | ✓ | ✅ (search input active in M4; refresh morphs arrow → spinner → cloud-done; focused search lifts to a white sheet) | M1 |
| Sidebar rail ↔ expanded, hover slide-out | ✓ | ✅ (labels added M4) | M1 |
| Dark theme + distinct note-color palette | ✓ | ✅ tokens + toggle + follow-system | M1 |
| Composer ("Take a note…", New list, New note with image) | ✓ | ✅ (list M3, image M5; expand on click/type; click-away saves) | M2 |
| Composer toolbar (collaborator, remind, format, color, image, archive, more, undo/redo) | ✓ | ✅ same row as the editor; reminder/labels/images/collaborators are held as a draft and applied right after the note is created | M2 |
| "Empty note discarded" | ✓ | ✅ snackbar | M2 |
| Masonry grid, PINNED/OTHERS sections | ✓ | ✅ shortest-column flow, 240px cards, FLIP moves | M2 |
| Note card hover toolbar (remind, collaborator, color, image, archive, more) | ✓ | ✅ all six: remind, collaborator, color/background, add image, archive, more (+pin) | M2 |
| 12 colors, light+dark | ✓ | ✅ verified via e2e in both themes | M2 |
| 9 background illustrations | ✓ themes, original art | ✅ 🔀 original line-art, theme-adaptive | M2 |
| Editor modal (formatting bar, Edited tooltip, undo/redo, close) | ✓ | ✅ `#NOTE/<id>` / `#LIST/<id>` deep link (DECISIONS #64; old `?note=` links are rewritten); morphs open/closed from its card; Esc/Ctrl+Enter close; undo/redo covers the body (TipTap), the title, the list items and the switch between text and list (session snapshot ring, DECISIONS #36, #80) | M2 |
| Rich formatting H1/H2/normal/B/I/U/clear | ✓ (May-2025 set) | ✅ TipTap, server-sanitized allowlist | M2 |
| Markdown as you type and paste | Keep has none | ✅ 🔀 headings 1–6, `**b**`/`*i*`/`~~s~~`/`` `code` ``, ``` fences, `> ` quotes, `---` rules, `- `/`1. ` lists, `[text](url)` links and `\|---\|` tables — typed or pasted with the extras on, and imported. `#` opens Keep's label menu everywhere (LINK-02); at the start of a line a space after it makes a heading instead | post-1.0 |
| Note formatting vocabulary | H1/H2/B/I/U (May-2025 set) | ✅ 🔀 widened to what markdown expresses: H1–H6, strikethrough, inline code, code blocks, quotes, rules, bullet/ordered lists, links, tables (sanitizer allowlist, DECISIONS #26 and #37) | post-1.0 |
| Tables | Keep has none | ✅ 🔀 simple tables only, by contract: a grid of header and body cells with no merging, widths or alignment — the three things a `\|---\|` row cannot carry — inserted from the formatting bar, kept rectangular by `fixTables`, and readable as a row in the card preview, `.txt` export and search (DECISIONS #37). Known limit: the editor squares a table up on paste and on every edit, not on open, so a ragged table written straight through the API or MCP shows ragged until someone edits inside it | post-1.0 |
| Delete all my notes | Keep has none (Takeout deletion only) | ✅ 🔀 Settings → Danger zone; typed-word confirmation, past the trash. Notes shared with you are left, not deleted; your labels go with your notes | post-1.0 |
| Calendar subscription (.ics) | Keep has none | ✅ 🔀 opt-in secret feed URL (`/api/calendar/&lt;token&gt;.ics`), rotatable/revocable in Settings; recurrence expanded into UTC events so wall-clock survives DST | post-1.0 |
| Create a note by email | Keep has none | ✅ 🔀 OpenKeep extra: a secret rotatable address `notes+<token>@<domain>` per account (account menu → Email to note), allowed-senders list, Message-ID idempotency; the receiver itself is instance configuration, off by default (`INBOUND_*`, DECISIONS #42–#43) | post-1.0 |
| Merge notes | Keep has none (Apple Notes does) | ✅ 🔀 "Merge" in the selection bar: the first note on the board keeps its id and per-user state, the rest are folded in (markdown sections into a text note, items into a list) and trashed | post-1.0 |
| Markdown import / export | Keep has none | ✅ 🔀 per-note "Download as .md", a `markdown/` copy of every note in the export zip (YAML front matter for labels/color/pin), `.md` upload and markdown-vault zips on import | post-1.0 |
| Print / "Save as PDF" | Keep has none | ✅ 🔀 "Print" in the note and card menus builds a clean sheet in the browser (title, images, body or checklist, labels + edited stamp), hides the app for `@media print` and names the PDF after the note | post-1.0 |
| Protect a note (PIN / password) | Keep has none (top-requested) | ✅ 🔀 "Protect note" hides title, body, checklist and images **server-side** and drops the note from search; the card keeps colour, pin and position. The account password — or an optional 4–8 digit PIN — reveals it for 15 minutes, per session. Per-user on shared notes; the public link goes dark while on; invisible to API tokens (and so to MCP); a reminder on it reaches the .ics feed and Google Tasks as "Protected note", and its push without a title — never its words. Hidden, not encrypted | post-1.0 |
| Autosave + limits (title 999, body 20,000) | ✓ | ✅ 🔀 500ms debounce, dirty-field patches, flush on blur; typing stops at the limits with Keep's notices (LIM-01), and with the extras a word and character count warns before the body cap | M2 |
| Archive view + undo snackbar | ✓ | ✅ Keep's order, messages and Undo, with Ctrl+Z on the board too (BOARD-01..03, DECISIONS #81) | M2 |
| Trash: 7-day banner, read-only, restore/delete forever/empty | ✓ | ✅ 🔀 + hourly purge job; retention configurable via `TRASH_RETENTION_DAYS` (default 7) and the banner states it | M2 |
| Version history + download | ✓ (.txt) | ✅ 🔀 session-boundary snapshots; snapshots store markdown, so a restore (an extra) keeps the formatting and the download is a `.md`; ten at a time, each under the name of who wrote it (HIST-02) | M2 |
| Grid ↔ list toggle | ✓ | ✅ synced via settings.viewMode | M2 |
| Checklists: Enter split, indent 1 level, drag reorder | ✓ | ✅ Ctrl+] / Ctrl+[ and dragging 25px sideways; an item and its sub-items are one block that is ticked, moved and deleted together (LIST-02..04, DECISIONS #85); Tab indents only with the extras | M3 |
| Formatting inside list items (H1/H2/Normal per item, B/I/U on a selection; "A" bar and shortcuts; kept through split, indent, move, check, reload and both conversions) | ✓ | ✅ COMP-02, DECISIONS #71; items are one block each, the plain `text` stays the projection for search/MCP/webhooks | post-1.0 |
| Undo right after "New list" (composer) | ✓ Undo live; back to "Take a note…"; Redo returns the list | ✅ COMP-03, DECISIONS #73; the composer's rows are undoable too | post-1.0 |
| Text and a checklist in one note | Keep has none | ✅ 🔀 extras only: "Add checkboxes" / "Add text" (a list with text above its checklist, DECISIONS #72); with extras off an existing one still shows and edits both halves | post-1.0 |
| Completed items section (collapsible, per setting) | ✓ | ✅ its items can still be edited, and the fold is remembered (LIST-06) | M3 |
| Uncheck all / Delete checked | ✓ | ✅ | M3 |
| Note ↔ list conversion (Ctrl+Shift+8) | ✓ | ✅ card + editor menus + shortcut; at once and with Undo, and refused with Keep's sentence when the note would not fit (CONV-05, CONV-06) | M3 |
| Card summary "+ N completed items" | ✓ | ✅ | M3 |
| Settings dialog (6 toggles/fields) | ✓ | ✅ instant-apply + theme select | M3 |
| Labels: 100 cap, Edit labels modal, sidebar, chips, routes | ✓ | ✅ 🔀 per-user, A to Z; renaming onto a name that is taken offers to merge the two (LAB-04); case-insensitive uniqueness **among siblings**; with the extras a colour and an emoji per label and a manual (drag/arrow) order | M4 |
| Sub-labels / folders | Keep has none (labels are flat; the #1 forum request) | ✅ 🔀 `parent_id` at any depth: a tree in the sidebar with persisted expand/collapse, `/label/Work/Clients/ACME` routes, and a label view (or `label:`) that always includes the sub-labels under it. The path is the identifier, so `/` is reserved in a name; deleting a parent takes its subtree (DECISIONS #38) | post-1.0 |
| `#` quick-labeling | ✓ | ✅ Keep's menu under the word, in the text, the items and the title (LINK-02) | M4 |
| Search: instant, filter tiles (Types/Labels/Things/People/Colors) | ✓ | ✅ client-side instant + server FTS endpoint (ts_headline snippet); Keep's six type tiles (not "Handwritten"), People tiles built from the corpus, every filter combinable; the box names the tile it searches in (SRCH-13) | M4 |
| Search: "Things" (Books, Food, Movies, Music, Places, Travel, TV) and More/Less on cards with more than a row | ✓ (Google's classifier) | ✅ 🔀 keyword/name lexicons in pt, en and es run on the client; same seven ids and tile order, a tile only when a live note has the category; `?thing=` filters and combines with the other filters. Approximate by nature (12 of 14 reference notes carry exactly Keep's labels), no Things tile in a saved search; a note filed wrongly is taken out with "Remove from results" (SRCH-12) | R10 |
| Search: archive grouping, "No matching results." | ✓ | ✅ results ordered by last edit, newest first, pinned in line, then the archived matches under "Archive" (SRCH-11) | M4 |
| Search operators | Keep has none | ✅ 🔀 OpenKeep extra (without it they are words like any other): `label:`, `color:` (palette name or everyday word), `has:`, `is:pinned\|unpinned\|archived\|unarchived`, `before:`/`after:YYYY-MM-DD` (edited day, UTC) and `-` to exclude a word or a filter; quoted values for names with spaces. One parser in `@openkeep/shared` runs in the browser over the corpus and inside `/api/search` as SQL, so the box, the API and the MCP `search_notes` all read a query the same way; each operator shows as a chip that rewrites the query when dismissed | post-1.0 |
| Saved searches | Keep has none | ✅ 🔀 "Save search" on the search screen turns the screen into a sidebar shortcut, next to the labels. The tile filters (type, label, color) are folded into the query language, so a saved search is a name plus the one string the box, `/api/search` and MCP `search_notes` all accept; the People filter, being a user id, rides alongside it. The same control removes it, and the list roams in `settings.savedSearches` (cap 20) | post-1.0 |
| Linking one note to another (`[[`) | Keep has none (every note is an isolated post-it) | ✅ 🔀 `[[` opens a note picker in the body and inserts a link labelled with the target's title; the editor follows it in the same tab, and the target lists a "Mentioned in N notes" panel nobody has to maintain. The link is an ordinary anchor carrying the app's deep link (`?note=<uuid>`, DECISIONS #29), so it round-trips through the sanitizer, `.md` export/import, versions, print and the MCP | post-1.0 |
| Reminders calendar view | Keep has none (Reminders is a list) | ✅ 🔀 a List / Calendar switch on the Reminders page, shown only with the OpenKeep extras on (off: Keep's page, untouched, and a remembered choice is ignored). A month grid with the language's week start, today marked, previous/next/Today, and each day's reminders as time + title with "+N more"; recurrence is expanded by the server in each reminder's own zone and drawn in the viewer's. Read-only: an entry opens the note. The choice lives in this browser's localStorage | post-1.0 |
| Note templates | Keep has none (a felt gap for people leaving for Notion/Obsidian) | ✅ 🔀 "Save as template" in the note and card menus moves the note onto a Templates shelf — a per-user flag on `note_members`, so it leaves the board, the archive, search, the reminder list and the `[[` picker in one step, and the same menu item brings it back. "Use template" is the copy the app already makes (a copy never inherits the flag), reachable from the composer, the mobile FAB and the template itself. The sidebar row and the entry points appear only once a template exists | post-1.0 |
| Find inside an open note (Ctrl+F) | Keep has none (missing for 13 years) | ✅ 🔀 bar over the editor, whole note in reading order (title + body/items), accent- and case-insensitive, `1/3` counter with wrapping Enter/Shift+Enter; closing it leaves the match in the text selected, or the cursor where it was; the body marks the matched words, the native textareas (title, items) are highlighted whole | post-1.0 |
| Images: multi-upload, stack above title, delete | ✓ | ✅ Keep's collage, picked, pasted or dropped, with Keep's upload states (CARD-13..15, PIC-01..03); magic-byte validation, EXIF strip, thumbs | M5 |
| Any other file attached to a note | Keep has none (images and audio only) | ✅ 🔀 `POST /api/notes/:id/files` accepts PDF, OOXML/ODF documents, legacy Office, zip/epub and text (≤ 25 MB, ≤ 25 per note); the bytes prove the container and the extension names the format inside it, so a declared mime is still worth nothing (DECISIONS #31). Download chips sit with the link previews on the card, in the editor and on the public link page, and every file is served `Content-Disposition: attachment` — never rendered on our origin. Findable with `has:file` and the "Files" search tile | post-1.0 |
| Drawings: full-screen editor (Selection / Eraser / Calligraphy / Marker / Highlighter tools with their menus and colour-and-size selectors, 28 colors × 8 sizes, Clear Page, grid paper, undo/redo, Fullscreen Mode, New drawing / Export as image / Delete current drawing, the one-time "Taking long notes?" tip, the pages of a note with several), re-editable | ✓ | ✅ names, boxes and roles measured on Keep (DRAW-01/02), the ink itself (DRAW-07), the pages, the paper that grows and the picture on the note (DRAW-08); 🔀 vector strokes + a PNG render, saved through the media queue, in-place re-save cache-busted | post-1.0 |
| Drawing extras: selection, canvas zoom/pan, drawing over a photo, auto-extending canvas | ✓ | ✅ 🔀 the lasso takes strokes it encloses whole and moves them in one undo step; ctrl+wheel and pinch zoom; the page grows as the ink nears its foot, as Keep's does; the viewer's pen ("Edit drawing", as in Keep) opens a drawing over a photo of the same note (`drawing_data.photoAttachmentId`), which the note then shows in the photo's place; with extras the editor's picture also offers a "Draw on image" shortcut; the zoom pill, the zoom and undo keys, space-drag, a page that rolls up under a pen held at its foot and the Delete selection button are extras too — the original stays attached, and the composite is stored as JPEG rather than megabytes of PNG | post-1.0 |
| Audio attachment playback | ✓ | ✅ Keep's player in the note and its mark on the card (AUD-01), over byte ranges; Takeout import ingests audio (3gp/m4a/mp3/ogg/aac/amr/wav, magic-sniffed) | M5 |
| Audio recording in the browser | Keep web cannot record (Android only) | ✅ 🔀 `MediaRecorder` from the editor toolbar, the mobile "Add to note" sheet and the FAB; a bar over the note shows the elapsed time with Stop / Discard, and the take stops itself at 10 min. The container is negotiated per engine (Opus in WebM, Opus in Ogg, AAC in MP4) and lands on `POST /api/notes/:id/audio`, where magic bytes decide the type as everywhere else — a WebM declaring a video track is refused | post-1.0 |
| Link previews + setting | ✓ | ✅ Keep's tiles on the card and in the note, with "Remove" and "Copy URL" (CARD-17); SSRF-safe pinned-IP fetch; browser loads images | M5 |
| Reminders: presets, custom, recurrence, view, chips | classic Keep UX | ✅ 🔀 native (per-user; DST-correct wall-clock recurrence incl. Keep's custom repeats, REM-06; "All day" shows the date alone, as Keep does); one that rang stays, dimmed, until it is completed (REM-07) | M6 |
| Web push + in-app notifications | classic Keep UX | ✅ 🔀 VAPID push (opt-in on first reminder) + in-app toasts; a second notice 24 hours later unless dismissed or completed (Help Center; DECISIONS #76) | M6 |
| Sharing: invite by email, single permission level | ✓ | ✅ registered users; whoever can edit may add and remove people (SHARE-07, DECISIONS #82); both-side sharing setting; 50 people per note; Keep's "Shared from" band and "This note has been shared with you" question on the first open (Open note / Delete note); Keep's "Note shared with you" email when the instance has SMTP, in the recipient's language with the sender's "via" in theirs and the owner as Reply-To (sender "… (via OpenKeep)": brand) | M7 |
| Sharing permission levels | Keep has only "can edit" | ✅ 🔀 "Can edit" / "Can view" per member, changeable after the fact; view-only freezes the shared content (title, body, items, attachments, type, version restore) but not the viewer's own pin, colour, labels, reminder or board order | post-1.0 |
| Public read-only link | Keep has none (sharing needs a Google account) | ✅ 🔀 the owner mints one address per note in the Share dialog (optional 7/30-day expiry); `/s/<token>` renders the note — title, body or checklist, images, drawings, audio — with no session anywhere on the path, `noindex` in the response and in robots.txt. Only shared content travels: no labels, reminder, pin or anyone's name. Re-issuing replaces the address, revoking deletes it, and trashing the note takes it dark until the note is restored (DECISIONS #30) | post-1.0 |
| Per-user pin/archive/color/labels/reminders/order on shared notes | ✓ | ✅ WS isolation integration-tested | M7 |
| ~1s realtime propagation | ✓ | ✅ <1s asserted; echo suppression via X-Client-Id | M7 |
| Keyboard shortcuts (map + ? dialog) | ✓ | ✅ scope-stack engine; registry = shared constant; the list-item four (`n`/`p`/`Shift+N`/`Shift+P`) reach their non-typing "selected item" via `Esc` out of the field — post-1.0 | M8 |
| Grid keyboard focus | j/k + Tab through cards | ✅ 🔀 by default every card is a tab stop and the arrows stay put, as in Keep; with the OpenKeep extras on, a roving tabindex — one tab stop per grid, arrows move it geometrically (masonry columns), j/k keep reading order | post-1.0 |
| Multi-select: hover check, marquee, top bar, bulk ops | ✓ | ✅ 🔀 hover check, mouse marquee (both buttons, add-only), background click clears, x, Ctrl+A, bulk pin/color/archive/trash/copy/labels (tri-state)/one Google Doc, with Undo (BOARD-02) — plus, with the extras, a bulk reminder, collaborator and merge, which Keep has none of | M8 |
| Drag reorder notes (per-user, synced) | ✓ | ✅ fractional positions; cross-section drag flips pin; a note that is pinned, archived or restored goes to the top, as on Keep (BOARD-01) | M8 |
| Sort the grid | Keep has manual order only | ✅ 🔀 "Sort notes" in the top bar: manual (default) · date edited · date created · title, roaming via `settings.noteSort`. Client-side over the corpus in Notes/Archive/label/search — Trash and Reminders keep their own order — and no sort writes a position, so drag is disabled off manual and switching back restores the arrangement. An OpenKeep extra: with the extras off the menu is gone and Keep's manual order applies, whatever sort was chosen before (it is kept for when they come back) | post-1.0 |
| Responsive: drawer sidebar, 1-col ≤600px | ✓ | ✅ 🔀 phones now mirror the Keep Android app instead (DECISIONS #23) | M8 |
| Mobile (<768px): search-pill bar, 2-up grid, create FAB, full-screen editor + bottom sheets, long-press select, full-height drawer w/ Settings | Keep web has none (Android app UX) | ✅ 🔀 CSS-breakpoint layer over the same DOM; untouched FAB notes discarded on close; e2e `mobile.spec.ts` | post-1.0 |
| PWA installable + cached reads | Keep has none | ✅ 🔀 Workbox precache + NetworkFirst API + update prompt; push in same SW | M8 |
| App shortcuts on the installed icon | Keep has none | ✅ 🔀 manifest `shortcuts` → New note / New list / New drawing, as deep links the shell already handles | post-1.0 |
| Share sheet target ("Share → OpenKeep") | Keep has none on web | ✅ 🔀 manifest `share_target` POSTs to `/share`; the service worker stashes the multipart body in the Cache API and the route drains it into a new note (text, url and images) | post-1.0 |
| Chrome extension that saves the page or a selection | ✓ (Keep's Chrome extension: title + URL + selected text) | ✅ `apps/extension`: toolbar popup (title, link, selection, your own text, one existing label), "Save selection to OpenKeep" in the context menu and a keyboard shortcut; a personal access token and one optional host permission, no telemetry, no server change. Chromium and Firefox builds; local validation only, not on a store yet ([EXTENSION.md](EXTENSION.md), DECISIONS #42) | post-1.0 |
| Takeout import | — (adoption feature) | ✅ 🔀 images + audio, 512 MB archives, media read on demand, version snapshot at import | M9 |
| JSON export | Takeout equivalent | ✅ | M9 |
| Offline edits survive reload | Keep has none | ✅ 🔀 IndexedDB outbox + localStorage draft mirror, list edits and conversions included (DECISIONS #22, #80); writing offline is an OpenKeep extra | post-1.0 |
| Local-first offline | Keep has none | ✅ 🔀 Per-account IndexedDB copy of the corpus, labels and settings: an offline reload or new tab boots and searches. By default nothing can be written without a connection, as on Keep (OFF-01..11, DECISIONS #79); with the OpenKeep extras everything can: every note write and every image/recording/file added offline is queued and replayed in order (media uploads exactly once, by client id). Offline text edits merge as on Keep (measured): different parts both apply, the same part keeps both texts, later device first; no dialog (Keep web shows none either; the Help Center's "Fix conflicting edits" was not reproduced) (DECISIONS #75). Sign-out wipes the account's local data (DECISIONS #63) | post-1.0 |
| Outgoing webhooks | Keep has none (no automation surface at all) | ✅ 🔀 Settings → Webhooks: up to 5 endpoints per account, each subscribed to any of seven note-level events (created, edited, state changed, trashed, restored, deleted, reminder fired). Every request is a signed POST — `X-OpenKeep-Signature: sha256=HMAC(secret, "<timestamp>.<body>")` — carrying `{event, noteId, note}` with the note as the API would return it, so n8n/Home Assistant never call back. Delivery is a queued job with capped exponential backoff, and reaching a private LAN address needs `WEBHOOK_ALLOW_PRIVATE_TARGETS` (DECISIONS #34) | post-1.0 |
| Instance administration | Keep has none (Google runs it) | ✅ 🔀 `ADMIN_EMAILS` puts an Administration panel in the gear menu: instance totals, disk use per account, an "allow new accounts" switch enforced where an account is born (form and OAuth alike), and account deletion with its notes and files. Session-only, so no PAT or MCP client reaches it; admin-ness comes only from the env, for an address a provider or the operator has proven, or an account that predates that rule (DECISIONS #32, #68) | post-1.0 |
| Storage quota per account | Keep has one Drive quota, not one per note-taker | ✅ 🔀 `USER_STORAGE_QUOTA_MB` caps attachment bytes per account (trash included), charged to the note's **owner** so it matches the panel's accounting; Settings shows usage against it and an upload past it is refused with `storage_quota_exceeded` (DECISIONS #33) | post-1.0 |
| Single sign-on with your own identity provider | Keep has Google accounts only | ✅ 🔀 any OpenID Connect provider (Authentik, Keycloak, Pocket ID) via `OIDC_*`: "Continue with <label>" on the login page, linking policy `off`/`verified-email`, `DISABLE_PASSWORD_SIGNUP` (DECISIONS, R17 entry) | post-1.0 |
| Passkeys and 2-Step Verification | In the Google account, not in Keep | ✅ 🔀 account menu → Security: passkeys (add, rename, remove, sign in) and TOTP with backup codes and trusted devices (DECISIONS, R18 entry) | post-1.0 |

## Unavoidable deviations (December 2026)

Differences that stay by design after measuring keep.google.com side by side
(same Chrome, 1440×900, device pixel ratio 1). The geometry around each one is
identical; the numbers are the pixels that still differ, with the area they
were counted over.

| Row | What differs | Why it stays | Measured |
|---|---|---|---|
| PAL-04 | The palette's nine background thumbnails | Google's illustrations are not reused; OpenKeep draws its own on a theme tint | Per 40×40 thumbnail (1,600 px): light 1,304–1,332 px (228–1,281 above 40 levels), dark 1,304–1,332 (131–1,244); the default "no image" thumbnail 76 (4) light and 73 (0) dark; the popup and its 22 option boxes otherwise identical |
| CARD-11 | Secondary text and the completed-item fade on the note colors where Keep's grey falls under 4.5:1 | WCAG 2.2 AA 1.4.3 (contrast) | Per colour, the list card plus 6px (64,008 px): the completed rows differ by 851–1,232 px (up to 39 levels) on the 8 adjusted light colours and 890–1,257 (up to 77) on the 10 adjusted dark ones, against 104–127 and 114 on the unadjusted; every other pixel is within 22 levels (FONT-02's declared font) |
| SRCH-08 | Which notes fall in Books, Movies, Music and TV | Keep classifies with Google's private model, which gives those four only to a note naming a work or an artist; OpenKeep's lexicons follow a reader, who also files "return the book to the library" under Books | 18 notes Keep classified: 12 exact, every one of Keep's 17 labels found, 6 extra (precision 74%); none of the 6 notes naming only the medium got a media label on Keep |
| SRCH-09 | The search screen's "More"/"Less" words while Keep's hover or focus wash is under them | WCAG 2.2 AA 1.4.3: Keep's #1a73e8 falls to 3.6:1 on its 15.7% wash (4.3:1 on hover alone); OpenKeep's go to #185abc there (#a8c7fa dark) | At rest identical; the focused "Less" differs by 191 px (up to 44 levels) of the expanded card's 235,872 |
| A11Y-03 | The cutout strips of an installed app on a notched phone held sideways | Keep's viewport leaves the page letterboxed by the browser; OpenKeep goes edge to edge for its phone layout and pads its bars by the safe-area insets, so the controls stay clear of the notch on both | Keep's header controls do not move under emulated 47px side insets; OpenKeep's move in by exactly the inset (`safe-area.spec.ts`) |

## Text parity (December 2026)

Keep's wording is compared literally, in English, Portuguese and Spanish,
against a reference read off keep.google.com ([parity/keep-strings](parity/keep-strings/README.md)):
i18n values in `pnpm test`, rendered accessible names in `e2e/tests/keep-strings.spec.ts`.
Deliberate differences:

| Where | Keep | OpenKeep | Why |
|---|---|---|---|
| "+ Item da lista" row (pt-BR) | Accessible name "Adicionar item de lista" | "Item da lista", the visible text | WCAG 2.5.3 (Label in Name): Keep's name does not contain the visible label, so a voice-control user saying what they see misses it. English and Spanish use Keep's names, which do contain it |
| Google apps, logo, "Copy to Google Docs" | Google chrome and brand | Absent or OpenKeep's own | Integration and brand (SHELL-01, SHELL-05, EN-10) |

**Accessibility (roles).** Where Keep's role is questionable ARIA, OpenKeep keeps
correct semantics; the names match Keep's either way.

| Element | Keep's role | OpenKeep's role | Reasoning (WAI-ARIA 1.2 / APG) |
|---|---|---|---|
| Drawer rows (Notes, Reminders, labels, Archive, Trash) | `tab`, with no `tablist` and no `tabpanel` | `link` (`aria-current` on the page) | A `tab` must be owned by a `tablist` and control a `tabpanel`; these rows navigate between pages, which is what a link is. Screen readers would announce "tab 1 of 0" |
| "Edit labels" in the drawer | `tab` | `button` | It opens a dialog; it selects no panel |
| Search field | `combobox` | `textbox` (in a `search` landmark) | A combobox must control a popup (`aria-controls`/`aria-expanded`); Keep's field has none, it filters the page |
| List item | `combobox` named "list item", on the row being edited only | `textbox` named "list item", on every row; `aria-autocomplete` and `aria-controls` while its suggestions are open | A row is a text field first, and the menu under a `#` or a completed item comes and goes; every row can be found by its role. The name is Keep's |
| Palette swatches | `option` in a `listbox` | `radio` in a `radiogroup` | Choosing a colour is a single exclusive choice that applies at once; radios announce the checked state, and the group labels are Keep's |
| "Label note" panel | `menu` with a text field in it, its rows `menuitemcheckbox` | a dialog with a text field and native checkboxes | A `menu` may only own menu items; the field in it would not be announced as one. The keys are Keep's (LAB-06) |
| Search-screen tiles (Types, Things) | `option` in a `listbox` | `button` | Each tile runs a search; nothing stays selected in the list |
| Keyboard-shortcut keys | Visual only | Visual only, `aria-hidden`; the cell's name is Keep's spoken description ("Press j for previous and k for next") | Same as Keep |

## Known deferrals in v1.0

Planned (or Keep-parity) items consciously not shipped in v1.0 — tracked here so
the table above stays honest. Roughly in order of user impact:

None at the moment.

Delivered since v1.0 (kept here so the list above stays honest about what it
once held): **offline media** — pictures, recordings and files added offline
are kept in the browser and uploaded once the note reaches the server
(DECISIONS #63); **Takeout `sharees`** — imported notes are still never shared
automatically, but who Keep had them shared with is now kept, shown to the owner
and re-shareable on their click; **Takeout `annotations` (WEBLINK)** — the title,
description and image Keep recorded for a link now fill that account's link
previews at import; **error reporting** — opt-in crash reports to a
Sentry-compatible endpoint (`ERROR_REPORTING_DSN`), off by default. See the
Roadmap entries and DECISIONS #65–#67.
