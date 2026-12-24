# Roadmap — what's left to build

> OpenKeep's living backlog. The idea: **tackle one item at a time** and mark it `[x]` when done
> (with the date, e.g. `[x] ... — done on 2026-08-02`). Originally written in pt-BR as a working
> document; it has since been translated to English like the rest of the repo's docs.
>
> Last updated: **2026-12-23** (nothing here is open any more; the last items to go were
> local-first offline, text and list in one note, OCR and transcription, the AI helpers, SSO and
> passkeys, S3 storage, Google Docs and Tasks, the browser extension and Spanish;
> before that: session undo/redo for the title and list items;
> protecting a note with a PIN/password;
> outgoing webhooks;
> per-account storage quotas;
> instance admin panel;
> note templates;
> attaching any file — PDF, documents, zip;
> sharing via a read-only public link;
> linking notes with `[[` and backlinks;
> in-browser audio recording;
> read-only permission when sharing;
> scheduled automatic backup; indenting a checklist item by dragging; saved searches; search operators; deleting all of the account's notes; iCalendar feed of reminders; color/emoji and manual order on labels; merging notes; roving tabindex + arrow keys in the grid, `/metrics`; alternative
> note sorting; print / save as PDF;
> before that: in-note search with
> Ctrl+F; bulk actions — reminder, labels and collaborator in the selection bar; markdown phases
> A, B and C — the note vocabulary is now markdown's, with
> `.md` import/export; PWA share target, "People" filter in search, WS auth in the handshake, sharee
> warning on import, login/signup e2e, API CSP, WS heartbeat, flush on blur, trash
> retention, manifest shortcuts, word counter)

**Effort legend** — `S` up to ~1 day · `M` 2–4 days · `L` 1 week or more.
**Impact legend** — `high` changes day-to-day use · `medium` a noticeable improvement · `low` polish.

Relationship to the other docs:

- [PARITY.md](PARITY.md) — Keep parity checklist. When a parity item here is completed, also
  update the corresponding line/section there.
- [FEATURES.md](FEATURES.md) — catalog of what Keep does and what v1.0 covered.
- [DECISIONS.md](DECISIONS.md) — architecture decisions; check them before implementing anything
  that touches them (e.g., no CORS, Better Auth core-only, LWW without CRDT).

---

## 1. v1.0 parity debts

The conscious deferrals listed in PARITY.md ("Known deferrals"), now with a plan of attack.
There were 16 in v1.0; the completed ones leave that list and are marked `[x]` here.

### 1.1 Visible functionality

- [x] **"People" filter in search** *(impact high · effort S)* — done on 2026-07-30
  **What:** a "People" tile in the search filters (collaborator avatars) + a combinable filter.
  **How:** the client corpus already carries collaborators → a client-side selector is immediate; on
  the server, a `collaborator` parameter on `/api/search` becomes an `EXISTS` over `note_members`.
  **Delivered:** `selectPeople` builds the tiles from the corpus itself (deduped, excluding me, excluding
  trash) and `?collaborator=<userId>` combines with text/type/label/color. On the server the `EXISTS` is
  a self-join of `note_members` (the outer row is mine, the inner one is theirs), also exposed
  in the MCP's `search_notes`. The chip falls back to the raw id if the person leaves the last
  shared note while the filter is on.

- [x] **"Reminder" and "Change labels" bulk actions** *(impact medium · effort M)* — done on 2026-07-30
  **What:** in the multi-select bar, the Remind button and the "Change labels" menu operating on
  N notes (the per-note flows already exist).
  **How:** reuse the existing popovers; in the labels state, show an indeterminate checkbox
  when only part of the selection has the label (Keep's behavior). Batch mutations =
  N optimistic PATCHes (the pattern already used in bulk pin/color/archive).
  **Delivered:** the three components were already controlled (`ReminderPicker`, `LabelPicker`,
  `ShareDialog`), so the batch is just wiring: `BulkReminderPicker` and `BulkLabelPicker` next to the
  existing `Note*` ones, and no API change. The tri-state comes from `selectBulkLabels` (all ×
  some), and `indeterminate` exists only in the DOM — there is no attribute — so it is applied by ref on
  every render, over the uncontrolled checkbox that was already there. Clicking a mixed checkbox falls to
  `checked=true` by the browser itself, which is Keep's behavior ("apply to all"), and the
  toggle only fires a PATCH on the notes that actually change. The bulk reminder receives *one* reminder from the
  selection just so it can offer "Delete reminder" — applying overwrites all, deleting clears
  all the ones that had one. **Mobile:** six 48px targets don't fit in 360px (the bar measured 397px), so
  the reminder icon is `max-md:hidden` and becomes an item of the "More" menu below `md` — the e2e measures the
  bar and fails if it overflows again.

- [x] **List-item shortcuts `n`/`p`/`Shift+N`/`Shift+P`** *(impact low · effort M/L)* — done on 2026-08-03
  **What:** navigate/move the checklist's "selected item" from the keyboard, as in Keep.
  **How:** requires an item focus state that doesn't type (today each item is a native
  `textarea`). Create an "item selection mode" in the checklist editor; bring the shortcuts back to the
  `?` dialog (they were removed from there to avoid advertising a dead shortcut).
  **Delivered:** the selection is **real focus** — the row's box, not the `textarea` inside
  it, is what holds DOM focus. That is what keeps `n` being the letter n while typing (the engine
  already hands any key that produces text to the field, `lib/keyboard.ts`) and
  makes it a shortcut as soon as the row takes over; as a bonus, focusing the row is what scrolls the list to it.
  The four shortcuts go in through the **`editor` scope that already existed** in `EditorModal`, via the
  checklist handle: a second `useKeyScope('editor', …)` would be one more modal scope on the
  stack and would silence the editor's own `Ctrl+F`.
  **The entry point is Escape**, as in the drawing editor: the editor opens with a field focused,
  so without it the shortcuts would only be reachable by tabbing out of the text. Escape inside an
  item leaves the field *for the item*; the next Escape, now on the row, closes the note as usual.
  Enter returns the cursor to the field, at the end of the text.
  **Moving is the same gesture as dragging, only discrete:** it moves one slot **within its own
  display group** (the "Completed items" divider is a wall) and reapplies the same clamp as the drag — the
  row that moves to the top loses its indent, because the first item is never indented. One undo
  step per move, and a single `PATCH` (`position` + `indent`).

- [x] **Indent a checklist item by dragging right** *(impact low · effort S/M)* — done on 2026-07-31
  **What:** besides `Tab`/`Ctrl+]`, dragging the item ~24px to the right indents it (Keep parity).
  **How:** in the drag handler (pragmatic-drag-and-drop), use the pointer's X offset to
  decide indent vs reorder; the first item remains non-indentable.
  **Delivered:** the same gesture now has two halves — the vertical one still decides the fractional
  position, the horizontal one decides the level —, and both travel in a single PATCH (`indent` and `position`
  were already fields of the same body, so no route changed). Dropping without leaving the row itself, which
  used to be a no-op, is now precisely the indent gesture.
  **The gesture's origin is the handle, not the pointer:** `dragstart` only fires a few pixels after
  the click (and, in automation, already at the destination), whereas the handle's box is exactly where the row
  still is — so `getInitialData` stores its center and the offset is measured from there.
  The level is judged against **where the row lands**, not where it came from: dragged right and to the
  top of the list it is the first row, and the first never indents — the same `canIndent` also
  fixes the old case in which a plain reorder took an indented row to the top.
  Since 24px is an invisible threshold, the row shifts under the pointer during the drag (only the
  ghost in the list; the native preview is a snapshot of the start).
  **In the e2e:** Playwright's `dragTo`, not a raw mouse — only it starts Chromium's native DnD —, and the
  drop target is chosen by whatever is on top at that point (unindenting ends up to the left of the
  editor column, over the scrim). The test also had to wait for the editor's **morph** to settle:
  measuring the dialog's box mid-animation gave different widths on every run.

- [x] **Drawing editor extras** *(impact medium · effort L)* — done on 2026-08-03
  **What:** lasso tool (move a selection of strokes), canvas zoom/pan, drawing over
  photos and a self-extending canvas (today the size is fixed at creation).
  **How:** strokes are already vectors (`drawing_data` jsonb, DECISIONS #24), so lasso/zoom are
  client-side transformations; drawing over a photo = a new `kind` linking to an image
  attachment as the background. Slice into 4 independent deliveries, in this order: zoom/pan → lasso →
  auto-extend → over photos.
  **Delivered:** in the four planned deliveries, one per commit. The view arithmetic became its own
  module (`lib/drawing-view.ts`), tested separately: the zoom floor is the scale that shows
  the whole page (zooming out beyond that only adds margin) and the pan is clamped so the paper is never
  half off-screen. The view only re-fits on its own until the person takes control.
  **The lasso takes the whole stroke or nothing:** a half-crossed neighbor stays where it is, so a
  loose circle around a word doesn't drag the one behind it along. Moving is a single undo step,
  and any undo/redo **drops** the selection — the history reworks exactly the strokes it
  points at. Escape now drops the selection before closing the editor.
  **Auto-extend needed a frame loop:** a pointer resting on the bottom edge sends no event
  at all, so what feeds the line and scrolls the paper is a `requestAnimationFrame`. Growing
  drops "fitted" on purpose: re-fitting a page that just got taller would shrink
  the ink mid-line, which is exactly the jolt we want to avoid.
  **The background photo is a reference, not bytes:** `drawing_data` gained `photoAttachmentId` (an
  optional field, no `version: 2` — old rows remain valid), the attachment DTO exposes it to the
  client so it doesn't have to fetch the vectors of every drawing, and the photo disappears from the note's stack (a single
  function, `selectImageStack`, used by the card, the editor, print and the public page).
  It stays attached because that is what keeps the drawing editable — and it comes back if the drawing is
  deleted. A composite over a photo comes out as **JPEG**: the same image as PNG would cost megabytes of
  someone's quota. Copying the note remaps the id to the copy's photo, otherwise deleting the original would take
  the copy's background with it.

### 1.2 Robustness and infrastructure

- [x] **Move the MCP OAuth server to Better Auth 1.7** *(impact medium · effort M)* — done on 2026-12-19
  Better Auth 1.7 replaces the `mcp` plugin with `@better-auth/mcp` on its new OAuth provider: new tables
  for clients, tokens and consents, new endpoint paths, and a consent page wired to the new client plugin.
  Until then OpenKeep stays on 1.6.25 with three advisories reviewed as not applicable (DECISIONS.md #40).
  Plan the move as one migration that copies registered clients and consents, and tell users their
  connected assistants must sign in again.
  **Delivered:** better-auth 1.7.31 with `@better-auth/mcp` and `@better-auth/oauth-provider`, and no
  reconnect after all: migration 0026 creates the provider's tables beside the 1.6 ones (kept), and 0027
  copies clients, given consents and every live token — the provider stores tokens as base64url(SHA-256),
  which SQL can compute. Opaque tokens via `disableJwtPlugin`, so disconnecting still ends access on the
  next request; the bridge keeps forcing consent and serves the old `/api/auth/mcp/*` paths as aliases.
  The consent page posts the provider's signed query, and the login page resumes the authorization through
  `oauthProviderClient`. The three `ignoreGhsas` are gone and the audit gate passes clean. DECISIONS.md
  has the details (the R01 entry); DEPLOYMENT.md says what the upgrade does to a running instance.

- [x] **Autosave flush on field blur** *(impact medium · effort S)* — done on 2026-07-30
  Today the flush covers debounce/close/Esc/`visibilitychange`/pagehide/unmount; what's missing is firing on a
  plain blur of the title/body. Add a blur handler that forces a flush of the dirty field.
  **Delivered:** `onBlur` on the title textarea and on the body's `useEditor`, both calling
  `autosave.flush()`. The anti-stomp guard doesn't regress: the PATCH fired by the flush stays
  in flight, and the field's own in-flight state is already excluded from the remote merge.

- [x] **Versions store markdown, not plain text** *(impact medium · effort S)* — done on 2026-07-30
  It wasn't on the roadmap: it surfaced while doing phase B. The snapshot stored `bodyText`, so
  restoring a formatted note returned plain paragraphs — the history silently destroyed exactly the
  formatting it was supposed to protect. Now the snapshot stores markdown (same serializer as the export), the
  restore rebuilds the html and the version download became `.md`. Old rows remain valid:
  plain text is valid markdown.

- [x] **Session undo/redo for the title and list items** *(impact medium · effort M)* — done on 2026-08-03
  TipTap's history covers only the body. Build the ring buffer of snapshots
  (title + items) per editing session, integrated with the editor's same Ctrl+Z/Y shortcuts.
  **Delivered:** a ring of 100 whole snapshots (`lib/field-history.ts` + `use-field-history.ts`),
  not of inverse operations — the items' vocabulary already has eight verbs, and inverting each one is
  eight chances to get it subtly wrong. **Rows are addressed by the local key, never by the
  server id:** undoing a deletion *creates* the row again, and the following steps must
  keep pointing at it. The step is recorded by an effect over the already-committed rows, not
  inside the op — that is what makes Enter (which changes a text and adds a row) a single step
  and leaves out every `setRows` nobody asked for (collaborator merge, id arriving from the
  server, the restore itself). And undo/redo stack the note **as it is on screen**, not the
  snapshot of the last step, so that an edit by a collaborator that landed in the middle isn't
  resurrected by a redo. Grouping per field in the same half-second window as ProseMirror;
  the shortcut goes to the surface where it was typed (the body keeps its own history until
  it runs out), and the bar's buttons follow the last edited surface. Converting the note resets the ring.
  See DECISIONS #36.

- [x] **Offline media** *(impact medium · effort M/L)* — done on 2026-12-19
  A note composed offline restores text/labels/reminder after a reload, but loses images; paused
  uploads don't survive a reload. Persist the blobs in IndexedDB alongside the outbox
  (DECISIONS #22) and re-enqueue the upload on replay (FormData doesn't serialize — store blob +
  metadata and rebuild).
  **Delivered:** every picture, recording and file — picked in the editor, on a card or in the
  composer, taken with the camera input or recorded — goes through one queue (`media-outbox.ts`):
  the Blob and what it takes to rebuild the request sit in the account's IndexedDB database, the
  note shows it at once from an object URL (the file and thumbnail URL helpers answer with it, so
  cards, the editor, the viewer and the audio player needed no change), and it uploads behind the
  note's own create through the per-note write chain. **Exactly once:** the item carries a
  client-generated attachment id that the image, audio and file routes accept as `?id=` and treat
  as an idempotency key — a retry after a lost response gets the stored attachment back (200), the
  same id on another note is a 409, and two racing attempts leave one row (the loser's bytes are
  removed). **Nothing lost silently:** transport errors and 5xx back off and retry; a full account
  keeps the item on the note in this browser, says so in the existing "storage is full" words, and
  retries at the next start; a file the server refuses for what it is leaves the note with the
  reason, as before; a browser too full to store the blob keeps it in memory, says so, and the
  unload guard holds the page until it is up. Survives a closed browser and an interrupted upload
  (e2e with a persistent profile, the first attempt's answer cut off after the server stored it).
  The composer no longer waits for the create to queue its pictures. Paste/drop of files is not an
  entry point the app has, so there was nothing to wire; drawings keep their online path. See
  DECISIONS #63.

- [x] **Grid virtualization from 60 cards/section** *(impact medium · effort L)* — done on 2026-07-31
  Today every card renders (practical ceiling ~5k notes, see ARCHITECTURE.md). The masonry engine is
  already absolute positioning → a render window by scroll range can be slotted in without changing
  the layout. Watch out for FLIP animations and the scroll anchor.
  **Delivered:** it had been in the code since commit `934b50e` ("render only the notes near the
  viewport") — the item just never got marked. The window kicks in from 60 notes per section, covers the
  viewport ± 900px and follows the scroll in 300px steps; every card still has a *rect* in the
  layout, so masonry, drag preview and scroll height don't know who is mounted.

- [x] **WebSocket heartbeat on the client** *(impact low · effort S)* — done on 2026-07-30
  The server pings every 30s; the client relies on reconnecting on visibility/online. Add a
  client-side timer that closes and reconnects if no message/pong arrives within N seconds.
  **Delivered:** an application-layer heartbeat (`WS_PING`/`WS_PONG` in shared) because the browser
  never exposes pong frames to JS — the client probes every 25s and closes the socket after 60s of silence (checked on the 25s tick, so 60–75s),
  falling into the normal backoff. The `visibilitychange` handler also drops a stale socket (the case
  of the laptop waking up, where the timers were frozen).

- [x] **Roving tabindex in the grid** *(impact low · effort S/M)* — done on 2026-07-31
  Every card is a tab stop (`tabIndex=0`). Implement roving: one tab stop per grid, arrows/j/k
  move the active focus — improves Tab navigation with hundreds of notes.
  **Delivered:** each grid exposes **one** tab stop (the focused note when it belongs to the grid, otherwise the first),
  so Tab crosses the board instead of walking through N cards — with the pinned section on screen there are two,
  one per grid. The arrows belong to the card itself (`onKeyDown`), not to the shortcut manager: the
  manager calls `preventDefault` on everything it matches, and hijacking the arrows globally would take
  page scrolling away from the user when no card has focus.
  **The detail that decides the design:** masonry has no rows — two neighboring columns almost never
  share a `y` —, so "the card below" isn't an index step. The direction comes from
  geometry (`components/grid/focus.ts`, pure and tested): the nearest card that
  **overlaps** the current one on the perpendicular axis wins. Up/down stay locked to the column, no exceptions
  (columns end at different heights; jumping sideways at the end of one would send focus to where the
  eye wasn't), while left/right fall to the nearest card in the half-plane when nothing
  is on the same level — otherwise the staggering could isolate a column. j/k remain the
  reading order. Taking focus requires `:focus-visible`: without it, every closed editor would hand back
  the card with the focus ring lit for mouse users.

- [x] **WS auth during the handshake** *(impact low · effort S/M)* — done on 2026-07-30
  Today the session cookie is checked right after the upgrade (closes 4401 before registering). Move
  the check to before accepting the upgrade (`upgrade` hook/`preValidation` of the WS route).
  **Delivered:** `preValidation` on the route checks Origin + session and throws the normal errors
  (`errors.forbidden`/`errors.unauthorized`) — `@fastify/websocket` only does the upgrade inside the
  handler, so replying from a hook leaves the request as plain HTTP and the rejected client
  gets 403/401 instead of a socket that opens and closes. No PAT here on purpose (browsers don't
  send `Authorization` on a WebSocket). The client doesn't look at the close code: it falls into the same
  backoff as always.

- [x] **CSP on the API's JSON responses** *(impact low · effort S)* — done on 2026-07-30
  The strict CSP covers the SPA/static files; the API responds with only `nosniff` + same-origin checks.
  Add a minimal CSP header (`default-src 'none'`) to JSON responses.
  **Delivered:** `API_CSP` (`default-src 'none'; frame-ancestors 'none'; base-uri 'none'`) in an
  `onSend` hook that decides by content type (`application/json` and `application/problem+json`), so
  Swagger UI, the SPA and attachment downloads keep their own headers.

- [x] **`/metrics` endpoint** *(impact low · effort S/M)* — done on 2026-07-31
  `METRICS_ENABLED` is already validated in the config but the route doesn't exist. Expose Prometheus
  (HTTP counters, pg-boss jobs, active sockets) behind auth/internal bind; evaluate Sentry
  as opt-in via env.
  **Delivered:** `GET /metrics` in Prometheus text format, **outside `/api`** on purpose —
  it isn't the JSON API (no session, no PAT, outside the OpenAPI) and scrapers expect it at the root. When disabled, the
  route doesn't exist (404), not a 401. It exposes requests and latency per route *template*
  (`/api/notes/:id` is one series; per id would be a cardinality bomb, and a request with no route falls into
  `unmatched`), pg-boss job runs and duration per queue, open sockets and Node's default
  metrics. The registry is **per instance**, not prom-client's global one: the integration suite
  spins up one app per test and registering the same name twice in a shared registry
  throws. Auth is a deploy choice: with `METRICS_TOKEN` it requires `Bearer` (constant-time
  comparison), without it it's open and the route should stay off the public listener — it's in
  DEPLOYMENT.md and in `.env.example`. The sockets gauge is sampled at scrape time, because a pair of
  counters drifts at the first socket that dies without a close frame. Sentry stays out (deferred, and
  the PARITY.md line now talks only about it).

- [x] **`sharees` warning on Takeout import** *(impact low · effort S)* — done on 2026-07-30
  Imported notes are never re-shared and nothing warns about it. At the end of the job, list in the import
  report the notes that had collaborators in Takeout ("N notes were shared — sharing
  is not imported").
  **Delivered:** the parser sets `wasShared` ignoring the owner's own entry (Takeout lists the
  owner among the `sharees`), the job adds it to the `summary` (`{imported, skipped, shared}`) and the dialog
  shows a second line with plurals in both languages. The count also covers notes skipped as
  duplicates — the warning is about the zip, not about what got in.

- [x] **Login/signup e2e through the UI** *(impact low · effort S)* — done on 2026-07-30
  The specs authenticate via the API. Add a Playwright spec covering signup, login, wrong password
  and logout through the interface.
  **Delivered:** `e2e/tests/auth.spec.ts` with two flows (signup → logout → guard → wrong password
  → login; duplicate email + short password). The spec has already paid for itself: Better Auth returns
  `USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` on signup, so the duplicate email was falling into the
  generic message — now both codes are accepted. A per-run `X-Forwarded-For` keeps the 10/min/IP rate limit
  out of the way on reruns.

---

- [x] **Release Drizzle transaction connections on timeout** *(impact medium · effort S)* — done on 2026-12-19
  Every pool now has connect, read and keepalive limits (`poolConfig()` in `apps/server/src/db/client.ts`),
  but Drizzle releases a transaction's client without the error and runs `BEGIN` outside its `try`: after a
  network drop, a stuck connection can go back to the pool, and a timed-out `BEGIN` loses its pool slot until
  restart. Patch Drizzle (`pnpm patch`) or wrap transactions so the client is released with the error. See
  `docs/learning/decision-database-client-limits.md`.
  **Delivered:** `patches/drizzle-orm@0.45.2.patch` (registered under `patchedDependencies` in
  `pnpm-workspace.yaml`; the Dockerfile copies `patches/` before `pnpm install`) moves `BEGIN` into the `try`
  and releases the pooled client **with the error** whenever its state is unknown (a read timeout, a connection
  that is no longer queryable, a failing `ROLLBACK`), so pg-pool destroys it; an ordinary exception or SQL
  error still rolls back and keeps the healthy connection. It also adds an `error` listener to the checked-out
  client, because pg emits `error` on a connection that dies mid-transaction and, with no listener, that is an
  uncaught exception. A patch rather than a wrapper, so all 24 call sites and Better Auth's adapter are covered.
  Proven in `test/integration/transaction-release.test.ts` against a real Postgres through a TCP proxy that
  stalls or cuts connections (`test/tcp-proxy.ts`) and with `pg_terminate_backend`: failure at `BEGIN`, inside
  the transaction, at `COMMIT`, a dropped network and a killed backend, each ending with
  `totalCount/idleCount/waitingCount` back to healthy and a working next query; 5 of the 10 tests fail on
  unpatched Drizzle. DECISIONS #44.

---

### 1.3 Accessibility follow-ups (audit of 2026-12-18)

A responsive and accessibility audit on 2026-12-18 (Playwright + axe in Chromium, Firefox and WebKit, plus a
code review against WCAG 2.2 AA) fixed the contained findings the same day: Enter activating links and
buttons, fonts blocked by the production CSP, focus visibility, safe areas, `<html lang>`, a 320px overflow
and more. These remain, because each one changes structure or design:

- [x] **Card semantics without nested controls** *(impact high · effort M)* — done on 2026-12-19
  The note card is a `div[role=button]` that contains checkboxes and toolbar buttons (axe
  `nested-interactive`, WCAG 4.1.2): assistive technology hears one button with hidden controls inside, and
  every card adds about eight tab stops. Give the card a dedicated "open" control (a group with a stretched
  open button) so the checkboxes and the toolbar stand on their own. Touches `NoteCard`, roving focus, drag,
  multi-select and the e2e helper `cardByTitle`, which finds cards by role.
  **Delivered:** the card is no single control any more, as in Keep. Its open action is a `role="button"`
  named by the title, stretched over the card's whole border box and first in the Tab order (Keep focuses the
  card itself; closing the editor hands the focus back to it, ring and all). The select mark, the pin, the item
  boxes, a new completed-items toggle (`aria-expanded`, folds the ticked rows on the card), the chips and the
  toolbar are siblings painted over it, with the content letting the pointer through, so nothing interactive
  sits inside anything else and axe's nested-interactive is gone. Tab order is Keep's measured one: card,
  select, pin, open boxes, toggle, ticked boxes, toolbar. The boxes are real checkboxes named by the item:
  Space or Enter ticks in place without opening the note (persisted, with undo and realtime as before). Card
  body links became styled spans (a preview, as in Keep: the click opens the note). It stays a `div` rather
  than a `<button>` because Firefox never starts a drag from a form control. Drag, the marquee, long-press,
  the roving stop (EXT-09) and virtualization are unchanged; `cardByTitle` still finds the open control by
  role and name, and specs that read a card's content now use `cardRootByTitle`. The hover shadow moved to a
  separate opacity-faded layer, as Keep draws it. DECISIONS #59; `checklists.spec.ts`,
  `keyboard-activation.spec.ts`, `a11y.spec.ts`.

- [x] **Contrast of completed items on colored notes** *(impact medium · effort S/M)* — done on 2026-12-19
  In the dark theme, struck-through completed items (`text-on-surface-variant`) drop to 2.8:1 on some note
  colors (`#9aa0a6` on `#7c4a03`), and a search highlight on a struck item to 2.2:1 (WCAG 1.4.3). Derive the
  secondary text color per note color, and add a colored checklist to `e2e/tests/a11y.spec.ts`.
  **Delivered:** measured on all 12 colors in both themes: Keep's grey fails 4.5:1 on 8 light and 10 dark
  colors, on the paper or on a chip's tint (down to 2.5:1 on dark Fog), and the 71% fade of completed items on light Peach and dark Sand, Sage
  and Fog. Every note surface (card, editor, composer, public page) carries `data-note-color`, and CSS moves
  `--on-surface-variant` (and the completed header's tokens) toward the text color only as far as 4.6:1 on the
  paper and on a chip's tint needs, and raises the fade (`--note-fade`) only where 71% is short; colors that
  pass keep Keep's values. The highlight on a struck item (#fdd663 under the fade) measured at 4.8:1 or more
  on every color in both themes, so it is unchanged; the audit's 2.2:1 could not be reproduced. The
  new `a11y.spec.ts` case seeds a list on every color and five backgrounds, with a struck item and a search
  match on it, and runs axe on the board, two editors and the search results in light and dark; it fails
  without the fix. DECISIONS #60.

- [x] **Card actions on touch screens wider than 768px** *(impact medium · effort M)* — done on 2026-12-19
  Above `md`, the card toolbar, pin and select circle appear only on hover, so tablets and touch laptops
  reach them only through the open note. Gate the hover reveal with `@media (hover: hover)` and offer the
  long-press selection at every width.
  **Delivered:** the hover-only reveal of the pin, select mark and toolbar is now gated by a `can-hover`
  variant (`@media (hover: hover)`): where the primary pointer cannot hover they simply show, and a mouse keeps
  Keep's reveal. Long-press already selected at every width; it now sits on the open control that covers the
  card. The label chip's ✕ uses the opposite `no-hover` variant. `touch-cards.spec.ts` covers touch emulation
  at 1024 and 1366px (tap select, tap archive, long-press) and a mouse at 1366px. DECISIONS #61.
  **Reversed the same day** once Keep was measured on a touch screen: Keep hides the three controls there too,
  until the card holds the focus, and a long press opens the note. OpenKeep now does the same; long-press
  selection is the phone layout's gesture only (DECISIONS #61, MATRIX CARD-10).

- [x] **Text alternatives for note images** *(impact low · effort S)* — done on 2026-12-19
  Note photos render with `alt=""` (`NoteImages`, `PhotoViewer`, the public page), so screen readers skip
  them. Keep has no alt text either; a generic "Image 1 of 3" or the file name would announce them.
  **Delivered:** "Image 2 of 3" / "Drawing 1 of 2" (just "Image" when alone), localized in en, pt-BR and es, in
  stack order, on cards, the editor, the composer preview, the photo viewer (it follows the arrows) and the
  public page. The editor's image buttons keep their action as the name and point at the picture as their
  description. File names are deliberately not used: images have none on the server, and the public page must
  not leak one; `public-share.test.ts` proves the published bytes carry no EXIF and nothing names the file.

- [x] **Smaller audit leftovers** *(impact low · effort S)* — done on 2026-12-19
  A visually hidden `h1` per view (axe `page-has-heading-one`); the label chip's remove button is hover-only;
  landscape safe-area insets for the top bar and the drawing header; the editor checklist checkbox is 16×16
  (WCAG 2.5.8); Firefox reports a CSP `eval` violation from the auth client bundle.
  **Delivered:**
  - [x] A visually hidden `h1` per view (`ViewHeading`: Notes, Reminders, Archive, Trash, Templates, Search,
    the label's name), and on the public page the title or "Untitled note" (the unavailable-link caption is
    the h1 there).
  - [x] The label chip's ✕ also shows while the chip holds the focus (so Tab reaches it) and wherever there is
    no hover.
  - [x] Left and right safe-area insets on both top bars, the selection bar and the drawing header; checked
    with Chromium's safe-area override in `safe-area.spec.ts`.
  - [x] Checklist boxes (editor and card) are 24×24 targets with the same 18px glyph in the same place.
  - [x] The Firefox violation still happened: zod 4 probes `Function('')` to decide whether it may compile
    its parsers. `lib/zod-csp.ts` switches zod to jitless before anything parses; Firefox 153 on the
    production build under the production CSP now reports no violation (checked on login and on the board).
    The CSP is unchanged.

## 2. Post-1.0 already planned (FEATURES.md)

Items that the catalog itself already lists as roadmap.

- [x] **In-browser audio recording** *(impact high · effort M)* — done on 2026-07-31
  The player and audio import exist; recording is missing (web Keep doesn't record — a good divergence).
  `MediaRecorder` → upload as an existing audio attachment. Transcription is in item 3.6.
  **Delivered:** the whole path already existed except the two ends — `kind='audio'` has been in the database since
  v1.0 and the player renders the attachment —, so the delivery is the recorder on the client and one route,
  `POST /api/notes/:id/audio`, which reuses the same `ingestAudio` as the Takeout import (it stores the bytes
  as they came: a recording is not a photo, and transcoding on the server would cost a media stack
  to lose fidelity). Entry points: a microphone button in the editor bar, an item in the mobile
  "Add to note" sheet and "Recording" in the FAB — the latter creates the note with the microphone already armed
  (`?record`, which the editor consumes and erases from the URL) and is born `new`, so refusing the permission
  doesn't leave an empty note behind.
  **The format is negotiated, not chosen:** each engine records in its own container (Opus in WebM in
  Chrome, Opus in Ogg in Firefox, AAC in MP4 in Safari) and doesn't accept the others', so the client
  asks for the first candidate the browser admits and the server sniffs the result like any
  upload. The only new format in the allowlist is WebM — and it required more than a signature: EBML
  doesn't say what's inside, so the rule also reads the *codec ids* from Tracks (it must declare
  audio and must not declare video), otherwise the audio route would turn into a video upload by accident.
  **The bar is the entire UI**: there is nothing to configure, so it shows that the microphone is open, for
  how long, and the two exits (Stop / Discard). Details that decided the design: (a) the time
  comes from the clock, not from counting ticks, so that a background tab reports the real duration
  — and the 10 min cap lands where it should; (b) the cap exists because of the forgotten tab, not because of the 20 MB limit
  (Opus only reaches it after hours); (c) Esc cancels the recording, not the note — while the bar is
  up it is the innermost thing on screen, and says so with a "Discard" next to it; (d) a take
  under 400ms isn't uploaded: measuring what Chrome writes, up to ~100ms the file is just a header
  (110 bytes, no declared track) and the server rightly refuses it — so tapping Stop on the way up
  answers "the recording was too short" instead of failing an upload; (e) closing the
  note midway **keeps** the recording: the audio has already been spoken, and the upload mutation is registered in
  `useMutation` (not in `mutate`) precisely to survive the editor that started it; (f) the audio
  attachment's remove button is always visible, unlike the image's — a native player takes up
  the whole row and there is no quiet corner left to reveal it.
  **In the e2e:** Chromium's fake device (`--use-fake-device-for-media-stream`) with the permission
  granted by the context, so what gets uploaded is a real WebM/Opus going through the sniffer — not a
  stand-in blob.

- [x] **OCR — "Grab image text"** *(impact medium · effort M/L)* — done on 2026-12-19
  Extract text from images into the body (Keep parity) and, ideally, index it in the FTS
  for search inside photos. Options: tesseract.js on the client (private, slow) vs a server-side
  pg-boss job. Store the text in an attachment field and concatenate it into the FTS document.
  **Delivered:** a server-side pg-boss job runs the Tesseract CLI (`OCR_ENGINE=tesseract`, packs in
  `OCR_LANGUAGES`, default `por+eng`, Spanish opt-in; shipped and on in the Docker image) on every image after
  upload, and a per-minute pass reads what arrived by import or email or before the engine was on.
  The text lives on the attachment (`text`, `text_status`, own `search_tsv`) and joins both the
  server FTS and the client search, behind membership; deleting the image drops it. The editor's
  More menu offers "Grab image text" on a note with an image (Keep's place, between "Show
  checkboxes" and "Version history"), appending every image's lines in display order to the end
  of the body (or as list items) through the normal edit path, with Keep's two announcements and
  the new one-time `undo-redo` tip band. No text, engine failure and no engine are handled (message,
  message, item hidden). DECISIONS #51; MATRIX MEDIA-01..05; `ocr.spec.ts`, `media-text.test.ts`,
  `engines.test.ts`.

- [x] **Automatic "Things" classification** *(impact low · effort M)* — done on 2026-12-19
  Keep-style automatic groupings (shopping, travel…) in search. A per-locale keyword heuristic
  already delivers the essentials; an LLM is overkill here.
  **Delivered:** Keep's seven categories (Books, Food, Movies, Music, Places, Travel, TV; the ids are Keep's,
  and the tiles come in their alphabetical order) are assigned by a deterministic, multi-label, lexicon-based
  classifier in `@openkeep/shared` (`lib/things.ts`, data in `lib/things-lexicon.ts`): accent-folded,
  whole-word matching over title, body, checklist items and any OCR/transcript text, with Portuguese, English and Spanish
  lexicons (plus language-neutral names: cities, sights, bands, authors, films, series) all applied to every note.
  A strong term scores 2 and a weak one 1, each distinct term once; a title hit counts half as much again; a category needs
  2 points (one strong term or two weak ones), rising with the length of the note. It runs **on the client, over the
  corpus the search already holds**, cached against the note object, so adding, editing or deleting a note moves the
  tiles on the next render with no job, column or index. The search screen gained the **Things** card (tiles only
  for categories with a live note, grey tiles with Material icons), `?thing=FOOD` as its own route parameter
  that combines with text, type, label, colour and person, and Keep's **More/Less** control on every card that
  holds more than a row (4 tiles, 8 colours). Saved searches do not carry a Things tile (they are query strings).
  **Measured agreement with Keep** on the 14 notes the orchestrator classified on keep.google.com (pt-BR, 2026-12-19):
  12 of 14 notes with exactly Keep's label set; of Keep's 17 labels all 17 are found (recall 100%) and 2 more are
  given (precision 17/19 = 89%): BOOKS on "Livro de receitas da viagem pela Itália" (Keep: PLACES, TRAVEL only) and
  MOVIES on the week plan that mentions the cinema (Keep: FOOD only). Per category (tp/fp/fn): BOOKS 1/1/0, FOOD 5/0/0,
  MOVIES 2/1/0, MUSIC 2/0/0, PLACES 3/0/0, TRAVEL 3/0/0, TV 1/0/0. The lists were written knowing these notes
  (several of their entities are in the lexicon because they are famous, not because they are special), so the figure
  is an upper bound: on 65 further notes written afterwards in all three languages the first run agreed exactly on 61
  (94%; the misses were two classic Brazilian novels, a city and a band named like a common word), and after widening
  the lists for those gaps on 63 (97%, 0 false positives; the two left are pinned as known misses). That set is no
  longer held out. Not done: any model, title/entity lookup beyond the curated name lists, languages beyond pt/en/es.

- [x] **Native masonry `display: grid-lanes`** *(impact low · effort S/M)* — done on 2026-12-19
  Progressive enhancement once it leaves Safari-only (DECISIONS #6). Keep the JS engine as a
  fallback; feature-detect and turn off absolute positioning.
  **Delivered:** support today (Playwright builds): WebKit 26.5 has `display: grid-lanes` and
  `flow-tolerance`; Chromium 151 only behind `--enable-experimental-web-platform-features`; Firefox 153 has
  neither (only the older `grid-template-rows: masonry` behind a pref, which is not used). `NotesGrid` asks
  `CSS.supports('display', 'grid-lanes')` once and lets the browser place the cards (`flow-tolerance: 0`, the
  JS engine's rule: shortest column, leftmost on ties) when every card is mounted and no drag runs; a
  virtualized section (60+ notes) and every drag use the JS engine, which keeps measuring so the hand-over
  moves nothing. `masonry.spec.ts` checks positions against Keep's flow, `j` order, a card growing and a
  drag-reorder: on the JS path (`chromium`), the native path (`chromium-lanes`, the flag on, in CI too) and,
  locally, WebKit (`OPENKEEP_E2E_WEBKIT=1`). DECISIONS #62.

- [x] **Full local-first offline** *(impact medium · effort L)* — done on 2026-12-19
  Today: reading via the SW cache + write outbox + draft mirror (DECISIONS #22). The final
  step is to persist the corpus (queries) and resolve conflicts more richly. Only tackle it with
  real demand — the current LWW model is a documented and accepted limitation.
  **Delivered:** one IndexedDB database per account holds the corpus (a per-note reference diff,
  protected notes redacted), the boot queries (session without its token, settings, labels, meta)
  and the outbox (every pending note write, paused or in flight). The page paints it before the
  first render, so an offline reload or a brand-new offline tab opens on the board and searches it
  client-side; trash, restore, delete forever, empty trash and labels joined the keyed outbox, and
  every server corpus is overlaid with what is still queued, so a refetch mid-replay never undoes
  an offline action on screen. The SW stopped caching the reads the local copy owns (its cache is
  shared across accounts). **Accounts:** writes replay only after the session confirms the account
  the copy belongs to; another account wipes everything and reloads; sign-out wipes all account
  databases, the SW caches, drafts and the pointer (and asks first when something has not
  synced). **Conflicts:** an offline write to the title or text carries the hash of the version it
  was made on; only the last queued value per field is sent; when the server's text has moved, it
  keeps it, files the device's version of the note in Version history and the device says "This
  note was also changed on another device…". Per-user state stays last-writer-wins. React Query's
  online flag now starts from `navigator.onLine`, which an offline cold start needed. See
  DECISIONS #63.

---

## 3. Beyond Keep — what people have always asked for

Researched in 2026-07 in international and Brazilian forums/press (sources at the end of the doc).
Recurring everywhere: **folders/hierarchy, markdown/better formatting, linking notes,
protecting notes, sharing via link/exporting, searching inside the note**. Each new item here is
a conscious divergence from Keep → when delivered, mark 🔀 in PARITY.md.

### 3.1 Editor and content

- [x] **⭐ Markdown — Phase A: typing and pasting** *(impact high · effort S/M)* — done on 2026-07-30
  **What:** the note "understands" markdown as you type: `# `/`## ` become H1/H2, `**x**` bold,
  `*x*` italic, and pasting markdown text converts to rich text. It is this roadmap's guiding idea.
  **How:** TipTap 3 — the extensions already in use ship *input rules* (check whether they're active in the
  current config and enable them); pasting via a markdown→ProseMirror serializer (e.g.,
  `prosemirror-markdown` restricted to the current H1/H2/B/I/U vocabulary). Nothing changes on the server:
  the resulting HTML already belongs to the sanitizer's allowlist.
  **Delivered:** StarterKit's *input rules* already existed but the heading was **dead** — both
  editors swallowed the `#` key to open Keep's quick-label, so `# ` never reached
  ProseMirror. The new rule: `#` is only intercepted when the block has something besides the hashes
  themselves; at the start of a block it types normally (allowing `#`/`##`/`###…`) and an input
  rule `#x` hands the gesture back to the label as soon as the next character proves it wasn't a heading —
  already with the seed in the picker's filter. Pasting is a converter of our own
  (`lib/markdown.ts`), not `prosemirror-markdown`: the vocabulary is Keep's, so a full
  parser would only produce nodes the sanitizer would discard — worse than pasting as text. It
  returns `null` when there is no markdown and the editor's normal path takes over. StarterKit's *paste rules*
  were turned off (`enablePasteRules: false`) because they are looser than the guards
  here and italicized `2 * 3 * 4`.
  *(In phase B this converter moved from `apps/web/src/lib/markdown.ts` to `@openkeep/shared` — it became
  the same engine used by paste, import, export, versions and MCP.)*

- [x] **⭐ Markdown — Phase B: import and export `.md`** *(impact high · effort M)* — done on 2026-07-30
  **What:** export a note as `.md` (note menu + in bulk in the zip export) and import `.md`
  files creating notes (title = H1 or file name; `- [ ]`/`- [x]` become checklist items).
  **How:** a ProseMirror→markdown serializer on the server (applies to the existing JSON export and
  to MCP); import as a lightweight job reusing the Takeout pipeline. It opens up interoperability
  with Obsidian/Joplin — the #1 migration reason cited in the forums.
  **Delivered:** the serializer isn't ProseMirror→markdown but html→markdown (`markdown-serialize.ts`
  in shared), because sanitized html is the format everyone already has at hand — server, MCP and
  browser — and ProseMirror only exists in the browser. "Download as .md" comes out of the note menu and the
  card without going through the server (same serializer on both sides; works offline), and the backup
  zip gained a `markdown/` folder with a copy of each note — those with YAML front matter
  (labels, color, pinned, dates), which the import reads back: exporting and importing is a round trip, not a
  loss. On the way in there are two paths: standalone `.md` files go through `POST /api/import/markdown` and import
  right away (it's parse + insert, a job would only add latency), and a whole vault comes in as a zip through the
  Takeout route, which now indexes `.md` entries besides the JSON ones (tool folders such as
  `.obsidian/` are left out). Fingerprint = name + bytes, so reimporting an intact vault doesn't
  duplicate anything. A file of only `- [ ]` becomes a list note; a mixed file becomes text with the literal
  boxes — the model has one checklist per note and doesn't know how to interleave (see "Text and checklist in the
  same note"; since R13, prose followed by a closing run of tasks imports as a mixed note, and tasks anywhere
  else stay literal text).

- [x] **⭐ Markdown — Phase C: extended syntax** *(impact medium · effort M/L)* — done on 2026-07-30
  **What:** strikethrough (`~~x~~`), inline code and code block, blockquote (`> `), horizontal rule (`---`),
  named link (`[text](url)`). A divergence from Keep's May-2025 set — mark 🔀.
  **How:** add the corresponding TipTap extensions + **widen the server sanitizer's allowlist**
  (today matched to Keep's set) + rendering on the card. FTS doesn't change (it indexes
  text). Decide the code block theme (no highlighting in v1 is fine).
  **Delivered:** the vocabulary became `NOTE_HTML_TAGS` in shared — h1–h6 (not just three: markdown has
  six and clamping lost hierarchy on import), `s`, `code`, `pre`, `blockquote`, `ul`/`ol`/`li`,
  `hr`, `a` — and the server's sanitizer is now generated from it. It still has no style
  attribute: what's left is `a[href]` (scheme limited to http/https/mailto, `target=_blank` +
  `rel="noopener noreferrer nofollow"`; a rejected href drops the tag and keeps the text),
  `ol[start]` and `code`'s `language-*` class. No highlighting, as agreed.
  **The bug that showed up along the way:** StarterKit's *input rules* aren't just loose, they
  didn't fire after a `<br>` — phase A shipped markdown that only worked on the first line
  of each paragraph. The text TipTap matches writes hard breaks as `%leaf%`, and the
  `(?:^|\s)` anchor doesn't see that; worse, consuming `%leaf%` in the match throws off TipTap's offset
  check (6 characters for a 1-position node), so the anchor became a lookbehind. The mark rules
  are now ours (StarterKit's are turned off via `enableInputRules`, which is a whitelist —
  the rule that matches first wins, so adding a better rule next to it wouldn't help) and they guard
  both sides of the delimiter, like the paste parser: `2 * 3 * 4` doesn't become italic, typed or
  pasted. ```` ``` ```` opens a code block at the third backtick, without waiting for a language — a note isn't a
  code editor. The formatting bar gained H3, strikethrough, lists, blockquote, code, block, link
  (with a url field) and horizontal rule, and became horizontally scrollable because of mobile.

- [x] **In-note search (Ctrl+F)** *(impact high · effort S/M)* — done on 2026-07-30
  **What:** find/highlight terms inside an open note — a famous absence in Keep for
  13 years ([Tom's Guide](https://www.tomsguide.com/computing/mobile-apps/google-keep-is-finally-adding-a-feature-thats-been-missing-for-13-years)).
  **How:** in the editor, a ProseMirror decoration highlighting matches + counter/navigation
  (intercept Ctrl+F when the editor is open; Esc hands the shortcut back to the browser).
  **Delivered:** a fixed bar at the top of the editor (Ctrl+F, "Find in note" item in the ⋮ menu and in the
  mobile "More" sheet), a `1/3` counter, Enter/Shift+Enter and arrows stepping with wrap in both
  directions. The search covers **the whole note in reading order** — title, then body (or items,
  when it's a list) —, is case- and accent-insensitive and brings the current match into view.
  **The highlight trade-off:** only the body is rich text; the title and list items are native
  `textarea`s, where there is no per-span marking — the browser doesn't paint the selection of an unfocused field,
  and stealing focus would break the bar's Enter. So the body marks the words (decorations) and the
  native fields are highlighted **whole** (a wash + a ring on the current one). Counting is per occurrence in
  both cases, so the number doesn't lie. Details that showed up along the way: (a) accent *folding*
  must **preserve length** — `normalizeForSearch` (NFD) doesn't work here because
  every offset becomes a document position, so "ß" and loose combining marks stay as they are instead of
  shifting the ruler; (b) the bar's Esc must stop propagation, otherwise it closes the note too;
  (c) the plugin owns the list of matches (the bar asks how many there were) so that the counted and the
  decorated doc are always the same, and the search transaction stays out of the history and out of the `update` event —
  autosave must not see a search as an edit; (d) a hit inside the collapsed "Completed items"
  section forces the section open; (e) the field highlight is an inset `box-shadow`, because `background`
  and `outline` already belong to Tailwind utilities on the same elements.

- [x] **Text and checklist in the same note** *(impact high · effort L)* — done on 2026-12-19
  **What:** Android Police's #1 complaint: ticking a checkbox converts the whole note into a
  list; they want paragraphs + checklists mixed.
  **How:** path A (big): checklists as TipTap nodes inside the body — collides with the
  `note_items` model (per-item endpoints, fine-grained LWW, MCP). Path B (pragmatic): keep both blocks
  in the same note (rich body **and** a checklist section), which Keep doesn't have. Decide before
  coding; B preserves the architecture and solves 80% of the request.
  **Delivered:** path B, with no new column and no new note type: a mixed note is a **list whose
  body has text** — the text above the checklist (DECISIONS #72). Converting to a list always
  emptied the body, so no stored note changed meaning, and the API, the MCP and the extension keep
  their two note types. With the extras on, "Add checkboxes" sits beside Keep's "Show checkboxes"
  (the text stays and a checklist opens under it), "Add text" opens a text field above a list, and
  the composer offers both. The rest followed from the body being an ordinary body: autosave and
  realtime, search (it already indexed both), version history (a list's snapshot now keeps its
  text), copy, merge (a list survivor keeps its text), the public link, print, `notes.json`, and
  markdown — the text, then the task list, which the importer reads back as a mixed note. "Hide
  checkboxes" folds the items in after the text. With the extras off the creation UI is Keep's, and
  an existing mixed note still shows and edits both halves: nothing is hidden or dropped. It
  shipped with formatting inside list items (COMP-02, DECISIONS #71), so the checklist half carries
  headings and bold/italic/underline like the text half.

- [x] **Linking notes (`[[` + backlinks)** *(impact high · effort M)* — done on 2026-07-31
  **What:** typing `[[` opens a note picker (like the labels' `#`) and inserts a link chip;
  a "mentioned in" panel (backlinks) in the editor. A recurring request (Keep treats each note as an
  isolated post-it — [XDA](https://www.xda-developers.com/i-used-notion-obsidian-and-evernote-only-to-go-back-to-google-keep/)).
  **How:** reuse the quick-label popover; link = a TipTap mark with the note's uuid
  (`?note=` is already a stable deep link, DECISIONS #13); backlinks = a client-side index over the
  corpus + a column/query on the server for large accounts. Sanitizer: allow the attribute.
  **Delivered:** the link **is not a new node** — it's an ordinary `<a>` carrying the app's own
  deep link (`?note=<uuid>`), and no attribute was created. That is the decision that pays for the rest: the
  vocabulary, the sanitizer, the markdown serializer, the `.md` round trip, versions, print
  and MCP already know what an anchor is, so the link crosses all of that without any of
  them learning a new shape. The price lands on the sanitizer, which until now refused **every** relative
  href: `?note=<uuid>` gets in as an exact form (`parseNoteLinkHref`), not as a loosening, and
  it is the only link that doesn't get `target=_blank` — a note isn't an external destination, and opening a tab would be a
  second copy of the app. The click is intercepted in the capture phase, ahead of both the
  browser's navigation and TipTap's handler.
  **The gesture is an input rule, not keydown** (unlike `#`): what makes the gesture is the *second*
  bracket, so there's nothing to decide on the first — a lone `[` still starts a markdown
  link. Input rules already don't fire inside code, which is exactly right here. Both
  brackets are eaten and what's left in the note is the link, never the syntax.
  **The label is a copy of the title, not a reference:** renaming the target later leaves alone the sentence
  that was written around it — that's what `[label](href)` means in the file, and it's the
  gentler behavior. The picker also doesn't create notes: linking to something that doesn't exist yet is another feature.
  **Backlinks are the same link read from the other side**, sweeping the corpus the client already has —
  the same bet as instant search — for the exact quoted href, not the bare id (a
  note that merely *mentions* `?note=…` in the text isn't a backlink). Only the body carries links; a
  checklist item is plain text, so a list note never shows up as a source.
  **The detail that decided the UI design:** the popover steals focus, and giving it back is what separates
  a usable gesture from an unusable one — inserting in the same turn of the loop would put the cursor in the body only for the
  close to take it away a frame later, leaving the writer stranded next to a link. The
  insertion waits one turn, and the e2e asserts this by continuing the sentence after choosing the note.
  `[[` and `#` went into the `?` dialog together: neither is a key combination, so there is no
  way to discover them by trying modifiers.

- [x] **Note templates** *(impact medium · effort M)* — done on 2026-08-01
  **What:** save a note as a template and create from it (composer → "New from
  template"). An absence felt by those moving to Notion/Obsidian.
  **How:** an `is_template` flag on the membership or its own table; create = clone the content
  (reuse "Make a copy", which already copies color/labels/images).
  **Delivered:** one column (`note_members.is_template`) and **no new route**. A template is per-user
  state, so it lives where pinning and archiving live — the same `PATCH /api/notes/:id/state`,
  the same `member` level at the chokepoint — and "use template" is the `POST /api/notes/:id/copy` that
  already existed, because the copy is born with the flag at its default: a used template returns a **note**, not a
  second template. That is what makes the feature fit in one session.
  **Saving as a template moves the note, it doesn't duplicate it:** copying would leave two things to keep in
  sync and one to delete by hand. It is the archive gesture — it vanishes from the board, the snackbar offers
  undo right away, and the same menu item is the way back. That is also why the editor closes
  on save: the note has just left the screen that was underneath.
  **The shelf is a single exclusion, stated once:** `onBoard()` in `note-selectors.ts` (outside the
  trash and outside templates) governs the board, archive, labels, reminders, search, `[[` targets
  and backlinks — and `/api/notes`'s `view=templates` plus `/api/search`'s `EXISTS` repeat the
  same cut on the server side, otherwise MCP would see templates where the browser doesn't. **Trash beats the
  shelf**: a discarded template shows up in the trash (and returns to the shelf when restored),
  because discarding has to stay reversible. `archived` and `is_template` are independent —
  taking a note off the shelf returns it to the archive it came from.
  **What only appears after the first template:** the "Templates" row in the sidebar, the button in the composer
  and the item in the FAB, by the same rule that already applies to labels and saved searches — someone who never makes a
  template never sees the feature. The picker is a dialog, not a popover, because the two entry points
  (the composer bar on desktop, the FAB sheet on mobile) can't share an anchor.
  MCP gained `view=templates` in `list_notes` and `is_template` in `set_note_state` (so an agent can file a
  note on the shelf and take it back); there is no template-specific tool.

- [x] **Attach any file (PDF etc.)** *(impact medium · effort M)* — done on 2026-07-31
  **What:** today only image/audio/drawing; self-hosters ask for PDF, docs, zip.
  **How:** a new `kind='file'` in `attachments` with an extension+magic-bytes allowlist and a size
  cap; a download chip on the card/editor. PDF gets a preview later (same-origin iframe).
  **Delivered:** `kind='file'` alongside image/audio/drawing and one route, `POST /api/notes/:id/files`,
  modeled on the audio one (its own 25 MB cap told to busboy per request, no pass through
  sharp, bytes stored as they came). The new column is a single one, `filename` — and it is required
  exactly when the attachment is a file (a database `check`), because a document is the only attachment whose
  **name is content**: without it there is nothing to show on a chip and no way to name the download.
  **The rule that decides the allowlist: the bytes prove the container, the extension names which format it is.**
  A PDF has its own signature, but `.docx`, `.odt`, `.epub` and `.zip` are the same zip byte for byte
  (and `.doc`/`.xls` the same OLE2), so a signature alone doesn't distinguish them and a declared mime is still
  worth nothing: the extension picks **among the entries of the family the bytes fell into**, and
  an extension outside the table is 415. Text is the only family without a signature — there the proof is the content
  (it decodes as UTF-8, with no NUL or stray control character), which refuses a binary renamed to `.txt` without
  pretending to guess a charset. The table (`FILE_TYPES` in shared) is read by both sides: the server
  decides, the client builds the picker's `accept`.
  **A download is always a download.** `Content-Disposition: attachment` (with the ASCII + RFC 5987 pair,
  otherwise `orçamento.pdf` arrives mangled) is sent only for `kind='file'`: images and audio exist to
  render on the page, but opening an arbitrary file on **our own origin** is handing out the origin
  for free — which is why html is not in the allowlist and still doesn't get served inline.
  The same rule holds on the public route, which already served bytes by token.
  **Where the chip ended up:** next to the link-preview chips, in the footer of the card and the editor — not in the
  image stack above the title. A document is something the note points to, not something it
  shows; since the server already forces the download, the chip is an anchor and nothing more. Entry points: a paperclip in the
  editor bar and an item in the mobile "Add to note" sheet. The composer remains image-only: it
  holds files in memory before the note exists, and that is the "offline media" item.
  **Along for the ride:** `has:file` (with `has:pdf`/`has:document` as synonyms) and the "Files" tile in
  search — the type filter was already generic over `attachments.kind` in both executors, so
  no new SQL line. PDF preview remains deferred, as foreseen here.

- [x] **Simple tables** *(impact low · effort L)* — done on 2026-08-03
  A classic request, but heavy: TipTap's table extension + sanitizer + rendering on the card +
  export. The dependency ("after markdown C") is gone — what's missing is the `|---|` in shared's parser/serializer,
  `table/tr/td` in the allowlist and a minimal row/column UI.
  **Delivered:** exactly those four pieces, and the "simple" in the title became the design rule —
  the *serializer* decided the scope, not the editor. GFM doesn't write a merged cell, a column
  width or (in a vocabulary with no style attributes) alignment, so the allowlist gained
  `table/thead/tbody/tr/th/td` and **no attributes**, and TipTap's cells were extended to
  say the same: `colspan`/`rowspan` stay in the schema because prosemirror-tables reads both
  to build the column map, but they come in fixed at 1 and are never rendered — a table pasted from
  a web page arrives unmerged instead of arriving with a merge that the first save would silently
  undo. It became DECISIONS #37.
  **The two invariants that hold this up:** every table is rectangular (prosemirror-tables' `fixTables`
  runs on every transaction, and the parser pads/trims each row to the header's width,
  like GFM) and the first row is the header, written with `th` or not — markdown has no
  headerless table. The parser requires a pipe on **both** lines to see a table:
  without that, `a` over `---` (a rule here, setext in CommonMark) would become a one-column table and
  `- a | b` over `- | -` would stop being the two-item list it appears to be.
  **Where the UI ended up:** one slot in the formatting bar with two controls — outside a table a plain
  button that inserts a 3×3 with a header, inside it the row/column menu. Two controls and
  not one: a menu trigger takes focus while it decides whether to open, and the first letters typed
  in the new cell went along with it.
  **Along for the ride:** pasting a markdown table already works (same parser), and it survives `.md`
  export, import, versions, print, public link and MCP without any of them learning a new node.

- [x] **Word/character counter** *(impact low · effort S)* — done on 2026-07-30
  In the editor footer (next to "Edited…"), a word/character count of the body — the limits
  (19,999) are invisible today until they overflow.
  **Delivered:** the desktop footer and the mobile "More" sheet. The count comes from the same
  `htmlToPlainText` the server uses, so the number matches the limit actually applied; from
  90% of the cap on, the characters half becomes "used / 19,999" in red. A list-type note
  counts its items.

### 3.2 Organization and search

- [x] **Sub-labels / folders (hierarchy)** *(impact high · effort M/L)* — done on 2026-08-05
  **What:** the #1 request in Brazil and elsewhere ("folders are missing"; flat labels don't scale —
  [Edivaldo Brito](https://www.edivaldobrito.com.br/as-melhorias-do-google-keep-nao-sao-suficientes-para-mudar-minha-opiniao-sobre-o-app/),
  [Medium](https://kurtis-redux.medium.com/from-google-keep-to-obsidian-its-not-complex-features-that-end-the-chaos-it-s-simple-6c093ea21d2d)).
  **Delivered:** a nullable `parent_id` on `labels`, free depth, and everything else followed from it —
  a "folder" is still just a label with children, as the plan foresaw. A tree sidebar with
  expand/collapse (it's the *collapsed* state that is saved in `localStorage`, so that a newly created
  sublabel shows up on its own), a splat route `/label/Work/Clients/ACME`, and a filter that includes
  descendants both in the label view and in search's `label:`.
  **The decision the item forced wasn't the column but the identifier.** With per-level
  uniqueness — which is what lets `Work/Ideas` and `Personal/Ideas` coexist, the whole point of
  folders — the name stops identifying a label in the account, and what identifies it becomes the
  **path**. That cut across the whole surface that resolved by name: route, `label:`,
  `GET /notes?label=`, the six MCP tools and the markdown front matter (which now exports the
  path, so a round trip rebuilds the tree instead of flattening it). The price is `/` being reserved
  inside a name — blocked in `zLabelName`, not in a CHECK, so that old names containing a slash
  keep working and stay addressable; it's just no longer possible to create them. It became DECISIONS #39.
  **The unique index is the subtle part:** `(user_id, coalesce(parent_id, uuid-nil), lower(name))` — the
  `coalesce` is mandatory, because a unique index treats NULLs as distinct and would let the account have
  two root labels with the same name. Since every existing row enters with a null `parent_id`, the new
  index is the same constraint as the old one for today's data: no account can
  have a pair that it would refuse.
  Deleting a parent takes the subtree with it (cascading self-FK, `note_labels` cascading behind it) — the notes
  stay, and the dialog asks for confirmation when there are children. Reordering and re-nesting became **one** verb
  (`move(id, parentId, index)`, a single PATCH), because in a tree they are the same gesture: the drag reads
  three zones per row (before / inside / after) and the →/← arrows on the drag handle mirror that
  on the keyboard. No new MCP tool — it's still 59.

- [x] **Color/emoji and manual order on labels** *(impact medium · effort S/M)* — done on 2026-07-31
  A color or emoji per label (chip and sidebar) + reordering by dragging in the sidebar instead of a fixed
  alphabetical order. Reuse `fractional-indexing` (DECISIONS #12).
  **Delivered:** three columns on `labels` (`color`, `emoji`, `position`) and a single `PATCH /api/labels/:id`
  — renaming, coloring, giving an emoji and reordering are the same verb, each field optional. The color is from the
  **same palette as notes** (`NOTE_COLORS` + the `--note-*` tokens that already exist), so a colored
  label doesn't invent a second color language: the chip gets painted and the sidebar swaps the generic
  tag icon for the label's own mark (emoji when it has one, otherwise the color dot).
  The emoji is decorative — `aria-hidden`, because the name is next to it — and comes from a short list plus
  a free field: a full emoji picker is a megabyte of data for an ornament.
  **The migration is the part that demands care:** `position` is `NOT NULL` and the table already has rows, so
  it enters null, is filled with `row_number()` **in the current alphabetical order** (freezing what the
  account already sees, in keys `a0…az` of `fractional-indexing`'s base62 alphabet, which covers the cap of 50)
  and only then becomes `NOT NULL`. Someone who never drags anything notices no difference; a new label enters
  at the end, not in the middle of the alphabet.
  **Where the drag ended up:** in the "Edit labels" dialog, not in the sidebar. In the sidebar each label
  is a navigation `Link` that also becomes an icon in the collapsed rail and a drawer item on mobile —
  dragging there competes with the click that navigates. The dialog is already the management screen, has stable
  rows and gained its own drag handle; the sidebar reflects the chosen order. The ↑/↓ arrows on the
  handle move one slot (dragging alone isn't accessible) and that is the path the e2e exercises.
  Only the moved row is written — one fractional position —, and dropping back into the same interval writes
  nothing. MCP keeps `rename_label` as name-only: color and order are a visual decision, and
  no tool was left owing existing behavior.

- [x] **Alternative note sorting** *(impact medium · effort S/M)* — done on 2026-07-31
  Keep only has manual order. Add a per-view selector: manual (default) · edit
  date · creation date · title. Client-side over the corpus; persist in settings. Doesn't touch the
  fractional positions (manual remains the source of truth).
  **Delivered:** a "Sort notes" button in the top bar (desktop and the mobile stack), with a
  radio menu and the preference in `settings.noteSort` — a single, global one, like `viewMode`, and not one per
  view: that's four columns for a selector nobody changes per screen. The button only appears where the
  order applies (Notes, Archive, label, search); Trash and Reminders have their own order and are left
  out. All the work is a comparator in `note-selectors.ts` — `byPosition` was already the only
  ordering point —, so no server route changed.
  **The detail that decides the design:** alternative sorting and dragging can't coexist. Dropping
  a card outside the manual order would write a position the screen isn't even showing; so outside
  `manual` the `dndSection` disappears from the home grid and dragging simply doesn't exist — no
  sort writes a position, and going back to manual returns the arrangement intact (the e2e asserts this
  by comparing the initial order with the one after returning). Other details: (a) the comparator always breaks ties
  by fractional position, so notes with the same edit minute don't swap places on every
  render; (b) title uses `localeCompare` with `sensitivity: 'base'` and `numeric`, and an untitled note
  falls to the end — an empty string at the top would be a block of mute cards; (c) dates are ISO in UTC, which
  compare lexicographically (same trick as the trash); (d) React Query's `select` is now
  memoized by `noteSort` on the four routes, otherwise the corpus was reordered on every render.

- [x] **Search operators** *(impact medium · effort M)* — done on 2026-07-31
  `label:groceries`, `color:blue`, `has:image|list|reminder`, `is:pinned|archived`,
  `before:/after:2026-01-01`, `-term`. A client-side parser over the corpus (search is already
  instant) + translation into `/api/search` parameters for large accounts/MCP.
  **Delivered:** a single parser, in `@openkeep/shared` (`parseSearchQuery`), running on both sides:
  in the browser it becomes the corpus filter and in `/api/search` it becomes an SQL condition. The operators
  travel **inside `q`**, not as new route parameters — so the same string the person
  types is the one an agent sends through `search_notes`, and the API gained no surface. The vocabulary
  is English in both languages (a localized `label:` would have to cross i18n to reach the server, which
  has no locale), but `color:` accepts the everyday word besides the palette name —
  `color:blue` and `color:fog` are the same filter, via the map Takeout already used.
  **The rule that avoids surprises:** what isn't understood becomes text. An unknown key, an invalid
  value, `https://example.com` and a `label:` still being typed are search words, never an invisible
  filter — and every recognized operator shows up as a chip, whose × **rewrites the query**
  (the box and the chips are one state, not two). Negation: `-` works for a word and for a filter
  (`-label:work`), and the flags have a spelled-out negative (`is:unpinned`), because `-is:pinned` and
  `is:unpinned` have to say the same thing. A date has no negative — `-before:` is a word.
  **Details that decide the behavior:** (a) repeating `label:`/`has:` is AND, repeating `color:` is OR
  (a note has only one color; AND would never return anything); (b) `before:`/`after:` compare the edit's **UTC day**
  on both sides — the client compares the ISO prefix and the server receives the explicit `Z`, so
  neither does timezone math; (c) in FTS, exclusion isn't the negation of AND: the note must not
  contain **any** of the words, so `buildPrefixTsquery` gained a `|` mode and the condition is
  `NOT (a:* | b:*)` over the body **and** items; (d) `label:` is the only operator resolved outside the
  pure filter — the corpus only has ids, so the route translates name→id (a name nobody has resolves to
  itself and matches nothing, which is the honest answer for `label:typo`).

- [x] **Saved searches** *(impact low · effort S/M)* — done on 2026-07-31
  Save a search+filters combination as a sidebar shortcut (becomes a "smart label").
  Unblocked: the operators above are already the language to save — the whole search fits in one string
  (`q`), so the shortcut is a name + that string in settings, with no new schema.
  **Delivered:** a "Save search" button on the search screen itself, next to the chips, and the list in
  `settings.savedSearches` (a `jsonb` column in `user_settings`, cap of 20) — the same DTO the
  client already has at hand, so the settings PATCH and the `settings.updated` event make the shortcut
  show up in other tabs with no new route.
  **The decision that holds up the rest: what's saved is the canonical query.** The type, label
  and color tiles are folded into `q` (`has:list`, `label:"to do"`, `color:coral`), because the search
  language already expresses them — so there is **one** representation to store, show and
  hand to an agent, instead of a shortcut with half the filters in the string and half beside it. The
  exception is the "People" filter: a collaborator is a user id, which no operator writes, so it
  travels in a field of its own on the entry and is part of its identity.
  **Where the management ended up:** the button is a single state — an unsaved search offers the name, a saved
  search offers removal. It's the same reason the label drag went to the dialog:
  in the sidebar each item is a navigation `Link`, and hanging an "×" there competes with the click that
  navigates. The name comes prefilled with the query itself (it's what the person just typed) and the sidebar
  link matches by path **and** search — otherwise two shortcuts would light up together on the same route.

- [x] **Merge notes** *(impact low · effort S/M)* — done on 2026-07-31
  In multi-select, "Merge" concatenates bodies/items/images into one note (Apple Notes has it, people
  miss it —
  [Jornal em Destaque](https://www.jornalemdestaque.com/tecnologia/eu-uso-o-google-keep-todos-os-dias-mas-esses-recursos-do-apple-notes-ainda-me-deixam-com-ciumes/580398/)).
  The originals go to the trash (undoable for 7 days).
  **Delivered:** `POST /api/notes/merge` receives the list and **the first note survives** — it isn't
  a new note: it keeps the id (deep link, reminder, collaborators and per-user state stay
  intact) and the others go to the trash. What decides which is first is the **screen order**
  (`viewNoteIds`), not the corpus order: the user is looking at the board.
  **The survivor's type decides the rest:** a text note receives each source as markdown, with the
  source's title demoted from `#` to `##` (the serializer is the same as the `.md` export, so
  formatting, lists and code survive); a list note receives items, and each source's title
  becomes an item — otherwise it would be the one thing the merge silently erased. There is no third
  option because the model has one checklist per note (see "Text and checklist in the same note";
  since R13 a list survivor keeps its own text and the sources still fold into its checklist). Attachments
  are **copied**, not repointed, so that the source in the trash stays whole and restores complete.
  **No undo button, on purpose:** the sources are in the trash, but the survivor already has the
  merged text — an "undo" that only returned the sources would leave everything duplicated. The way
  back is the forced snapshot in the version history (taken before merging) plus the trash.
  It requires owning **all** the notes, including the survivor: merging throws the sources away, and
  throwing away is an owner's business.

- [x] **Reminders calendar view** *(impact low · effort M)* — done on 2026-12-19
  A monthly alternative to the Reminders list, showing the occurrences (the rrule wrapper already
  expands recurrence). Read-only in v1; clicking opens the note.
  **Delivered:** a List / Calendar switch on the Reminders page, **only with the OpenKeep extras
  on** — with them off the page is Keep's list, and a remembered choice is ignored. The month grid
  (`RemindersCalendar`) takes its week start, month and day names from `Intl`, marks today,
  navigates by month and by key (one tab stop; arrows, Home/End, PageUp/PageDown, Enter into a
  day), shows three entries per day plus "+N more" that expands in place, and on a phone swaps the
  entries for dots with the chosen day's list under the grid. An entry opens `?note=<id>`.
  **Where the recurrence runs:** the client has neither `rrule` nor each reminder's anchor, so a
  new read-only `GET /api/reminders/occurrences?from&to` (session or PAT; the caller's own
  reminders on notes they still belong to; not trashed, not templates) expands them with the
  existing wrapper in each reminder's zone and answers with ids and instants only — titles come from
  the notes the page already has, so protected notes stay blank. The window is capped at 100 days
  and 400 occurrences per reminder (`truncated` says so). The client pads the grid by the extreme
  UTC offsets (−12/+14) and files each instant under its day in the viewer's zone, so it never
  needs a zone's rules. Snoozed reminders sit at their snoozed time; done ones are struck through.
  The list-or-calendar choice is kept in this browser's `localStorage`, not on the account
  (DECISIONS #43).
  **A bug found underneath:** `wallToUtc` read a wall time that does not exist (02:30 on a
  spring-forward night) with the wrong offset — an hour early in New York, and on the previous
  evening for São Paulo's 2018 midnight gap — which also made the fire job early. Fixed to RFC 5545
  and pinned by tests.
  **Not done:** creating or moving a reminder from the calendar (read-only in v1), week and day
  views, and an MCP tool for the occurrences.

### 3.3 Sharing, privacy and export

- [x] **Read-only permission when sharing** *(impact high · effort M)* — done on 2026-07-31
  **What:** Keep only has "can edit"; view-without-editing is a constant request.
  **How:** a `role` column (`editor`/`viewer`) on `note_members` — it lands exactly on the
  `assertNoteAccess` chokepoint (DECISIONS #9), which now receives the level required by each route. UI: a selector in the
  collaborators dialog; a viewer keeps their own state (pin/color/labels) by the model's definition.
  **Delivered:** a third value (`viewer`) alongside `owner`/`collaborator` and a third level in the
  chokepoint — `member` < `editor` < `owner`. Each route still makes **one** call to
  `assertNoteAccess`; the work was classifying which level each one requires. `collaborator` keeps
  that name as the editing level: renaming it `editor` would rewrite stored rows, the `Collaborator`
  DTO, the WS vocabulary, MCP and both locales to say the same thing.
  **The classification is the design:** shared content (title, body, items, attachments, note type,
  restoring a version) is `editor`; the note's existence (trash, restore, delete, merge,
  share) is `owner`; and everything the `note_members` row stores per user — pin, archive,
  color, background, position, labels, reminder — sits at `member`. Someone who can only view organizes their own board
  like anyone else, and that falls out of the model instead of being an exception inside it. "Make a copy" is also
  `member`: the copy is a new note belonging to whoever copied, and whoever can read could already retype it.
  **A permission change has to reach an open editor**, so it travels in an event of its own
  (`collaborator.role_changed`) carrying the role of whoever was affected — the same event redraws the
  collaborators list for everyone and flips that person's note to read-only live (TipTap's
  `editable` is read when the instance is created, so there is an explicit `setEditable`). On the
  client the same cut lives in `lib/note-permissions.ts` (`canEditContent`), which is UI honesty
  and not authorization: a button that could only give a 403 doesn't stay on screen, but every call still hits the
  chokepoint — and the 403 has its own code (`note_read_only`) so the client can say *why* instead of
  "forbidden".

- [x] **Share via public link (read-only)** *(impact high · effort M)* — done on 2026-07-31
  **What:** "no option to share by link" is one of the 6 missing features at
  [Android Police](https://www.androidpolice.com/google-keep-missing-features-annoy-me/).
  **How:** a random token per note (`share_links`: id, note_id, token, expiry, revocable) →
  a public route `/s/<token>` (light SSR or a no-auth SPA) with rate limiting; images served by a signed
  URL derived from the token. Exclude from robots; revoke = delete the row.
  **Delivered:** `note_share_links` is **one row per note** — `note_id` is the primary key —, so
  sharing by link is a switch and not a list: issuing again overwrites the row and kills the previous
  address in the same gesture ("regenerate" and "revoke" are the same guarantee, and there are never two
  live addresses to keep track of). The token (24 bytes, base64url) is stored in the clear for the same reason as the
  iCalendar feed: the URL *is* the credential and has to stay copyable from another device.
  **What the reader receives is a projection, not the whole note** (`zPublicNote`): only shared
  content — type, title, body, items, attachments, the owner's color and the dates. Everything the
  `note_members` row stores per user (labels, reminder, pinned, archived, position) is left behind,
  and nobody's name or email travels: the page is the note, not the account behind it.
  **Attachments ride on the same token** (`/api/public/notes/:token/attachments/:id/:variant`) instead of a
  separate signed URL — the token already limits the lookup to the note itself, so an id borrowed from another note is
  a 404 by construction; a second secret would buy exactly that plus a rotation problem.
  **Details that decide the behavior:** (a) a note in the trash makes the link stop responding without
  deleting the row, and restoring the note brings it back — discarding is reversible, and the link should be
  too; (b) an invalid, expired and revoked token
  give the same 404, no oracle; (c) the whole anonymous surface is rate limited, replies
  `X-Robots-Tag: noindex` and is repeated in a `robots.txt` that blocks `/s/` — the SPA *fallback* stamps
  the same header on the page, since a single HTML serves every route; (d) the page sits **outside the
  `_shell`**: there is no session to guard, no sidebar to draw and nowhere to navigate to; (e) the optional
  expiry (7/30 days) is a selector, not a date field.

- [x] **Share several notes at once** *(impact low · effort S)* — done on 2026-07-30
  In the selection bar, "Collaborator" applies the invite to the N notes (Android Police also mentions it).
  It only depends on reusing the existing dialog in bulk.
  **Delivered:** the same `ShareDialog`, with the collaborators list empty (in bulk there is no single
  list from which to remove anyone — removal remains per note) and a new subtitle line
  saying how many notes the invite will land on. Only my notes get in: the selection is filtered by
  `role === 'owner'` and the menu item disappears when none is left. Inviting fires N POSTs,
  closes the dialog and clears the selection; failures still show up in `invite`'s own error snackbar
  (one per note that refuses, e.g., already a collaborator).

- [x] **Delete all of the account's notes** *(impact low · effort S)* — done on 2026-07-31
  **What:** an item requested outside the roadmap: an exit in Settings to wipe the account in one go,
  instead of deleting note by note (the trash is emptied too).
  **Delivered:** a "Danger zone" in the Settings dialog, with `POST /api/notes/delete-all`.
  **The confirmation is the typed text, not the button** — the confirm button is born disabled and only
  arms when the word (`DELETE`, translated) is typed, with the count of what will vanish
  on screen while typing. The request body also carries a literal
  (`{"confirm":"delete-all-notes"}`): an accidental script POST isn't enough, because behind this route
  there is no trash.
  **What it doesn't do:** it doesn't touch anyone else's data. My notes are destroyed (along with the attachment
  files); notes merely **shared with me** I just *leave* — my `note_members` row goes away, the note stays with
  the owner. The **labels go too** (revised on 2026-07-31: the first version kept them): they are mine and only mine, and wiping the account on purpose shouldn't leave
  a sidebar full of names that no longer organize anything — the dialog says how many, and the label of
  whoever shares with me stays theirs. The
  `notes.purged` event notifies my other tabs (sending a `note.removed` per note would be thousands), and
  collaborators receive the right event for each half: `note.removed` on mine, which
  ended, and `collaborator.removed` on theirs, which only lost a collaborator.

- [x] **Protect a note with a PIN/password (hide)** *(impact medium · effort M)* — done on 2026-08-03
  **What:** a "locked" note: content blurred/hidden (including in search) until the account
  password or PIN is confirmed. Android Police's top 6.
  **Delivered:** a `locked` flag per membership, "Protect note" in the note and card menus. The
  decision that defines the rest: **the server hides, not the client**. A protected note leaves
  the API already without title, body, items and attachments — the "blur it in CSS" version would fall to an F12, and
  nobody installs a lock that only fools the owner. What's left is what the board needs to
  draw the card in the right place (color, background, pinned, position, labels, collaborators): a protected
  note can still be dragged, colored and archived, because none of that tells what it says.
  **The lock lives in `assertNoteAccess`**, and that is what makes it verifiable: every read and every
  write already went through there, so no new route can grow outside it. Whoever needs to pass
  carries `allowLocked` — there are four cases, all about the lock or the card, never about the
  content. The paths that **don't** go through the chokepoint had to repeat the check, and they are
  exactly the ones that would leak: the attachment bytes (an `<img>` reads a note as well as text does) and
  the public link — a protected note that the whole internet can still read isn't protected, so the link
  is erased along with it (reversible, like the trash).
  **Search doesn't return the note "empty", it returns nothing**: a blank result would already answer the
  one question the lock exists to refuse — whether there is a note about *that*. The same
  rule on the server and in the client-side corpus.
  **Unlocking is per session, for 15 minutes**, kept in memory (restarting the process locks
  everything again — a feature). Per session, not per account: unlocking on the phone can't uncover
  the laptop left open on the office desk. Since "did this request inherit the unlock?" is request-scoped
  like a request id, it travels in `AsyncLocalStorage` instead of becoming a parameter in
  thirty service functions — and the default for missing context is `false`, so a pg-boss job,
  a WebSocket frame and a unit test see the redacted note, which is the answer that fails to the safe
  side. The **PIN (4–8 digits) is a shortcut for the password**, with the same scrypt as Better Auth, and that is why
  it's the password that installs it; five wrong attempts cost five minutes, because what protects a four-digit
  secret is the counter, not the entropy.
  **Three things that only showed up along the way:** (a) the export is **not** redacted — it's a backup, not
  a view, and returning a zip that silently lost content would be worse than any
  leak (`locked` travels along, so restoring puts the curtain back); (b) content events
  skip whoever locked the note (`contentAudience`) — REST already denies them the text, and an event is the
  same text coming in through another door; (c) the service worker doesn't store what was read with the
  curtain open, and the marker is a header of ours, not `no-store` — Better Auth marks the session route
  that way on its own, and a worker that skipped everything with that header would stop storing
  precisely the session the app needs to open offline.
  **An API token never unlocks**, because you can't ask a token for a password: protected
  notes are invisible to MCP and to any agent, by construction and not by policy.
  **It isn't encryption** — the Settings section says so in so many words: the server
  still reads the note.

- [x] **Export as PDF / print well** *(impact medium · effort S/M)* — done on 2026-07-31
  Note menu → "Print/PDF": a dedicated print stylesheet (clean note, no chrome) +
  `window.print()`. Solves "export as PDF or image" with no server-side dependency.
  **Delivered:** "Print" in the note's ⋮ menu, in the mobile "More" sheet and in the card menu. The page
  that goes to the printer **is not the app**: `lib/print-note.ts` builds an `<article>` of its own
  (title, images, body *or* checklist, footer with labels and "Edited …"), hangs it on `<body>`
  and `@media print` hides everything else. Printing the open editor wouldn't do — the title and list items
  are native `textarea`s, which come out clipped at the scroll height, and the modal would carry the app's whole
  frame along. Everything in the browser, like "Download as .md": it works offline and prints what
  the note says **now**, including the edit that autosave still owes (the menu flushes first).
  Details that showed up along the way: (a) the paper colors come from tokens repointed on
  `#print-root` (`--on-surface` etc.), not from `!important` on each rule — so `.note-body`,
  which already styles the markdown vocabulary, prints the same in both themes; (b) `document.title` becomes the
  note's title during printing, because that's where the browser takes the PDF's name from; (c) cleanup
  happens on `afterprint`, not on the return of `window.print()` (only Chrome blocks there) — and
  printing twice in a row undoes the previous sheet *entirely*, otherwise the old listener would restore
  the first note's title as the app's title; (d) images are awaited before the dialog (with a
  3s cap), since the sheet is `display:none` until the print media applies; (e) audio doesn't go
  to paper. The rule that hides the app needs `!important`: dialogs and popovers are positioned
  by inline style.

- [x] **Keep the people a Takeout note was shared with, and let the owner share again** *(impact medium · effort M)* — done on 2026-12-19
  **What:** the import said how many notes had been shared in Keep and then forgot with whom. Keep that, show it
  to the owner, and let them re-share on purpose — without ever inviting anyone for them.
  **How:** `sharees` become a small table (`note_keep_sharees`) that is information, not membership; the
  re-share goes through the normal collaborator path.
  **Delivered:** the parser keeps each sharee's email (lowercased, de-duplicated, the owner's own entry and
  junk dropped, at most 20) with the `type` Takeout wrote, and the import writes them in the same
  transaction as the note. Nothing else happens: no `note_members` row, no event, no email — the integration
  test imports a note shared with two registered accounts and checks that their boards stay empty and that
  only the owner's job feed heard anything. The owner's note DTO carries `keepSharees` (absent for anyone else, and
  for a curtained card), and with OpenKeep extras on the Share dialog gains **Shared in Keep with …**: one button
  per person, **Share with everyone**, and **Forget**. `POST /api/notes/:id/keep-sharees/share` answers per
  person — `shared`, `already_shared`, `no_account`, `not_accepting`, `sharing_disabled`, `limit_reached` — so one
  address without an account here never stops the rest, and the row keeps saying why. It is `addCollaborator`
  underneath, so the editor level (Keep's only one; `role: viewer` is accepted), the sharing switches at both
  ends, the cap and the realtime announcements are exactly those of typing the address. Addresses Keep never
  recorded are refused, so this is not a second invite box. **Re-importing an archive backfills** notes imported
  before this existed, which is how an old import catches up. The export carries the list in `notes.json` and, as
  `keep_sharees`, in the markdown front matter, which the markdown importer reads back (still unshared). Honest
  limit: Takeout does not say whether a sharee could edit or only read — Keep's collaborators all edit — so
  "roles" here is the `type` as recorded plus that default.

- [x] **Use the link data Keep recorded (`annotations`) when importing** *(impact low · effort S)* — done on 2026-12-19
  **What:** Takeout stores the title, description and picture Keep had fetched for each link; the importer
  threw them away and let the chips fetch every page again.
  **Delivered:** each `WEBLINK` annotation with a valid http(s) URL and at least one of title, description or
  image is stored in the existing `link_previews` table as that account's `ok` preview of the URL (normalized
  the way the cache keys it), so the chips draw immediately and nothing is fetched at import — the fetcher
  and its SSRF guard are untouched and remain the only thing that reaches out. **The row is keyed per account**
  (`sha256("annotation\0<user>\0<url>")`), not by the URL alone: the shared cache serves everyone, so an
  archive that claims "this URL is titled X" must not be able to answer for another person's note.
  `getOrQueue` looks at that row first (30-day TTL, then the live fetch takes over), then the shared cache, then
  queues a fetch — the re-detection fallback is unchanged, and it is also what runs for a link whose annotation
  had no data, a malformed annotation or a note that never had one. The image is stored as a URL the browser
  loads, like fetched previews; the chips do not draw it yet.

### 3.4 Capture and integrations

- [x] **PWA Share Target (share → OpenKeep)** *(impact high · effort S)* — done on 2026-07-30
  **What:** on Android/desktop, the installed OpenKeep shows up in the system's share sheet;
  sharing text/URL/image creates a note. Kills the native app's biggest practical advantage.
  **How:** `share_target` in the manifest (method POST + multipart enctype for files) → a `/share`
  route that opens the prefilled composer (the FAB's image flow already covers the rest).
  **Delivered:** `share_target` POST/multipart → the service worker drains the body into the Cache API
  (`share-target-v1`) and replies 303 to a `GET /share` that the router understands; the
  `_shell/share.tsx` route consumes the payload (one-shot: reloading doesn't create a second note) and falls into the
  same `useCreateAndOpenNote` as the FAB and the shortcuts. Cache instead of IndexedDB/postMessage because
  both sides already speak Cache and it stores `Blob` natively. It opens the editor instead of the composer
  — it's the same path as the other entry points and the one that exists on mobile, the share-sheet scenario.
  Living under `_shell` makes a share received while logged out go through login and come back, with the payload
  waiting. Two real bugs fell out along with it: the attachment upload fired before the note's POST
  existed (it now waits for the create, which also queues the file behind it when offline) and the
  editor closed on its own when the corpus reloaded before the create landed.

- [x] **Browser capture extension (clipper)** *(impact medium · effort M)* — done on 2026-12-19
  **What:** Keep has a Chrome extension; self-hosting has nothing. Select text → save as a
  note with the source URL.
  **How:** a minimal MV3 talking to the REST API via personal access token (`okp_…`, which already exist) —
  zero server changes. Publish on the Web Store as a sibling project (outside the monorepo? decide).
  **Delivered:** `apps/extension`, a workspace package built by esbuild (already in the repo) — `pnpm --filter
  @openkeep/extension build` writes unpacked `dist/chromium` and `dist/firefox` plus a zip of each, byte-for-byte
  reproducible, and it rides `pnpm build` so CI compiles it. Three ways in: the toolbar popup (page title, the
  address as a link, the selection as a quote you can untick, your own text, one existing label, then an **Open note**
  link to `/?note=<id>`), a *Save selection to OpenKeep* context-menu item, and `Alt+Shift+K` to save the page with
  one keystroke; the last two answer with a notice in the page (or a badge where the browser forbids scripts).
  Zero server changes, as planned: Chrome sends `Sec-Fetch-Site: none` for extension fetches, which the cross-site
  guard (#8) already lets through, so no CORS and no new route. The token lives in `storage.local` and the
  instance origin is requested as an *optional* host permission when the options are saved, so the manifest asks
  for no site access up front. Firefox rides the same code with an event-page manifest (`web-ext lint` clean, not
  run in a live Firefox). **Not done:** publishing — the Chrome Web Store and AMO need the maintainer's accounts,
  a privacy-policy URL and screenshots; the checklist is in [EXTENSION.md](EXTENSION.md). It became DECISIONS #42.
  Kept in the monorepo rather than a sibling project: it shares the version, the CI and the API contract.

- [x] **App shortcuts (manifest shortcuts)** *(impact low · effort S)* — done on 2026-07-30
  Long-press on the installed icon → "New note", "New list", "New drawing" (the FAB already knows how to create
  all three; it's just a route with a query param + `shortcuts` in the manifest).
  **Delivered:** `shortcuts` in the manifest pointing to `/?compose=text`, `/?compose=list` and
  `/?drawing=new` (the last one already worked). The FAB's creation became the `useCreateAndOpenNote` hook,
  reused by the `?compose=` handler, so both paths produce the same note. No icons
  of their own per shortcut — the system falls back to the app icon.

- [x] **Outgoing webhooks** *(impact medium · effort M)* — done on 2026-08-01
  **What:** a signed (HMAC) POST to a configurable URL when a note is created/edited/archived —
  unlocks n8n/Zapier/Home Assistant, a typical self-hosting request.
  **How:** a per-user webhooks table + a pg-boss job with retry/backoff hung on the same
  point that publishes to the WS (`publishToUsers`); payload = the existing DTO.
  **Delivered:** the hook-in is as planned — an optional *sink* in `publishToUsers`, rather than a new call
  in each of the ~40 routes that publish —, but **what goes out isn't what travels internally**.
  The socket talks to our own client, which ships with the server; a webhook talks to someone else's
  n8n, and every name there is a promise made to a stranger. So twenty internal events
  become seven note-level facts (`toWebhookEvent`): uploading an attachment, touching a checklist item and
  pasting into the body are all `note.updated`, and what has no note behind it (a job, settings, the purge of the
  whole account) simply doesn't go out.
  **The body is always `{event, noteId, note}`, with the note read at delivery time** via the
  normal per-user path — so the receiver never needs to call back, the per-user state
  (labels, reminder, pinned) is that of whoever requested the hook, and no receiver learns the format of
  our *patch results*. `note` is only null when the note no longer exists, which is the normal case for
  `note.deleted`.
  **Two things leave the hot path:** the set of accounts with a live address is kept in memory
  (every autosave publishes, and almost no instance has a webhook), and delivery is a pg-boss job with
  exponential backoff — five attempts, 1h cap — instead of an `await` inside the request.
  **The signature covers `<timestamp>.<body>`**, not the body alone: over the body alone it would be
  replayable forever. The secret is stored in the clear, unlike a PAT's hash, because
  we need to reproduce it to sign — and it grants access to nothing here, it only proves to the receiver that
  the request came from us.
  **A private address is a deploy decision** (`WEBHOOK_ALLOW_PRIVATE_TARGETS`): the link preview's SSRF guard
  is right for a multi-user instance and wrong for the homelab whose entire list of
  targets is on the LAN. The address is stored in both modes — only delivery is blocked —, so flipping the
  env doesn't force anyone to re-register anything. The response body is always discarded unread:
  a webhook can't become a way to fetch a page. It became DECISIONS #34.
  **Along for the ride, an event that is nobody's change:** `reminder.fired`. The job that fires
  reminders already announces on the same channel, and "when the reminder rings, do X" is the reason
  most people connect a notes app to anything.
  **The test is the button**: "Send test" delivers right away (it doesn't enqueue) so it can return the
  code the receiver answered — and delivers as `webhook.test`, never as `note.created`, otherwise
  a test would trigger the real automation. Managing is session-only like PATs, which also
  keeps the panel out of MCP.

- [x] **iCalendar (.ics) feed of reminders** *(impact medium · effort S/M)* — done on 2026-07-31
  A secret URL `/api/calendar/<token>.ics` to subscribe to in Google Calendar/Thunderbird/Proton.
  Reminders are already RFC-5545 inside (DECISIONS — rrule) → an almost direct mapping to VEVENT.
  **Delivered:** a per-account token in `user_settings` (null = no feed), created/rotated/revoked
  in a new section of the Settings dialog. The token stays **out** of the settings DTO on
  purpose: `zUserSettingsPatch` is the partial of `zUserSettings`, and a secret can't live in a
  body the client PATCHes. Stored in the clear, not hashed — the address *is* the credential and
  has to stay copyable from another device; rotating cancels all subscriptions at
  once. The `.ics` route has no session at all (a calendar client doesn't log in), is rate limited
  like any anonymous surface and returns the same 404 for an invalid token and for a token that
  once existed — no oracle.
  **The non-obvious decision: the feed doesn't export `RRULE`.** Recurrence is expanded into
  individual VEVENTs in UTC (a window of −30 to +365 days, cap of 366 per rule). The reason is DECISIONS
  itself: the expansion here runs in "fake UTC" in the reminder's timezone precisely to keep the
  wall-clock time across daylight saving, and reproducing that in iCalendar would require shipping
  a `VTIMEZONE` with each zone's transition rules — a whole library's worth of work to
  be wrong differently. Expanding uses the same expander as the job that fires reminders, so feed and
  notification never disagree. The price is that the feed is a projection, and that is why the header announces
  `REFRESH-INTERVAL:PT1H`. The serializer is pure and tested separately, including the 75-**octet**
  *folding* that can't cut a multibyte character in the middle (an emoji in a note title).

- [x] **Create a note by email** *(impact low · effort L)* — done on 2026-12-19
  A secret address that becomes a note. Requires receiving email (an inbound webhook from a provider or your
  own SMTP) — high complexity for self-hosting; leave it for last or as an optional plugin.
  **Delivered:** both ways in the item, behind one service. A built-in SMTP listener (`smtp-server`,
  `INBOUND_SMTP_ENABLED`) for an MX pointed at the host, and `POST /api/inbound/email` (raw `message/rfc822`,
  bearer secret checked before the body is read) for relays and providers, so an instance that cannot open
  port 25 still receives mail. Off by default, needs `INBOUND_EMAIL_DOMAIN`; the per-account surface (account
  menu → Email to note) is an OpenKeep extra and only appears when the instance has a receiver. The address
  is `notes+<token>@<domain>` with a lowercase base32 token (a mixed-case secret does not survive a mail
  server that normalizes the local part), shown masked, copyable, rotatable and switchable off; unknown or
  retired tokens are refused at `RCPT TO` with a 550. **From is a claim**, so the controls are the secret, a
  per-account allowed-senders list (the account's own email to start with) and — only when a relay in front
  stamps it — `INBOUND_EMAIL_TRUSTED_RELAY`, which demands that relay's topmost `dmarc=pass`. The built-in
  listener does no SPF/DKIM/DMARC of its own and the docs say so. Content: subject → title; `text/plain`
  preferred (after the `-- ` signature), else HTML through the existing sanitizer; jpeg/png/gif/webp
  attachments (not `cid:` decoration) become note images under the account quota, and a message whose photos
  do not fit is bounced whole rather than half-kept. **Idempotency is a row**: `inbound_messages` claims
  sha256(Message-ID) in the same transaction as the note, so two racing retries make one note and a retry after
  deletion does not bring it back. The note goes through `createNote`, so the owner row, the `note.added`
  event and the webhooks are the ordinary ones. Not done: SPF/DKIM verification in-process, per-account rate
  limits, non-image attachments, reply-by-email.

- [x] **Google integrations: Copy to Google Docs and reminders in Google Tasks** *(impact medium · effort M)* — done on 2026-12-19
  Keep web's two Google hooks, for instances whose operator configured a Google client (reverses the §4 entry for
  these two; Calendar, Assistant and the side panel stay out).
  **Delivered:** the grant is Better Auth's `linkSocial` with incremental scopes (`drive.file` on the first copy,
  `tasks` when the sync is switched on), offline access, tokens encrypted in the `account` row; OpenKeep refreshes
  and revokes them itself so "revoked" reads "Connect again" and an outage reads "try later". "Copy to Google Docs"
  sits in the editor's and the card's More menu where Keep has it, with Keep's two snackbars and "Open Doc"; the Doc
  (Drive HTML import) holds the pictures, an empty line, the bold title heading and the body, checklists as ☐/☑.
  "Save reminders in Google Tasks" (account menu → Google, off by default) mirrors each reminder as a task titled
  "<title> - <text>" with a link back, through an idempotent, retried pg-boss reconciliation; the reminder menu
  then shows Keep's line. Tested against a fake Google (OAuth, Drive, Tasks) in the integration tests and e2e
  (DECISIONS #54). Not done: the Tasks time of day (not in the public API), two-way sync, a multi-note copy from the
  selection bar, updating a task when only the note's text changes.

### 3.5 Self-hosting and administration

- [x] **Admin panel/routes** *(impact high · effort M/L)* — done on 2026-08-01
  **What:** the instance owner currently administers via SQL. Minimum viable: list users,
  disable public signup, delete a user (with a purge of data/files), disk usage per
  user.
  **How:** `ADMIN_EMAILS` in the env → a flag on the user; `/api/admin/*` routes + a simple page in
  Settings. Careful: keep it outside the PATs' scope (as is already done with token management).
  **Delivered:** the "flag on the user" foreseen here does **not** exist — who administers comes only from
  `ADMIN_EMAILS`, compared case-insensitively with the session's email. A column would have to answer who
  promotes the first admin on an empty instance, would be one `UPDATE` away from whoever
  reaches the database and would live far from whoever actually controls the machine; the env is already what the operator
  controls for the server to even start. Without `ADMIN_EMAILS` nobody administers: `GET
  /api/admin/me` answers `{admin:false}`, the menu item isn't born and the other routes are 403 for
  everyone. Everything is `rejectPatAuth` like token management — which also keeps the panel out of
  MCP, which talks to these same routes via PAT.
  **Only one thing becomes a database row:** `instance_settings`, a single row (`id = 'singleton'`, with a
  check), currently holding `signup_enabled`. A missing row = the default, so nothing needs seeding.
  **Signup is closed where the account is born, not on the signup route:** Better Auth's
  `databaseHooks.user.create.before` is the only point that both the
  form and the first OAuth login pass through, and it's read on every attempt — the native `disableSignUp` is
  decided at boot and wouldn't serve a runtime switch. An address in `ADMIN_EMAILS` gets through
  even with the door closed: whoever is the owner must be able to create their own account on an instance that already
  closed.
  **Deleting an account leans on the schema instead of reimplementing it:** every per-user table cascades
  from `user`, so the row going away *is* the deletion; what the database doesn't do is the attachment files,
  collected before the rows (a failure midway leaves a row pointing at a file, never the other way around) —
  the same order as `deleteAllNotes`. Two fences: the body carries the literal
  (`{"confirm":"delete-user"}`) and the dialog asks for the typed address, because behind this there is no
  trash; and an account still listed in `ADMIN_EMAILS` is refused — deleting the row would leave a name that
  comes back in the next minute, and if it were yours, it would take away the panel that would undo it.
  **The honest limit:** the session lives in a signed cookie for 5 minutes (`cookieCache`), so the
  browser that was open at the moment of deletion keeps answering for it until it expires — looking
  at an account with nothing inside. The integration test asserts exactly that instead of pretending
  an immediate 401.

- [x] **Generic OIDC SSO (Authentik/Keycloak/Pocket ID)** *(impact high · effort M)* — done on 2026-12-19
  **What:** the self-hosting community's #1 request for any app. Today: optional Google/GitHub.
  **How:** ⚠️ conflicts with the "Better Auth core-only, no plugins" stance (DECISIONS #4/19 —
  CVEs in plugins). Decide: (a) accept the pinned `genericOAuth` plugin + an audit gate, or
  (b) an own-rolled OIDC route in the mold of PATs (~code flow + PKCE + discovery). Document the
  choice in DECISIONS.md.
  **Delivered:** option (a). Better Auth's `genericOAuth` plugin, configured from `OIDC_ISSUER` (or
  `OIDC_DISCOVERY_URL`), `OIDC_CLIENT_ID`/`SECRET`, `OIDC_SCOPES` and `OIDC_BUTTON_LABEL`: discovery,
  PKCE, ID tokens verified against the provider's keys, "Continue with <label>" on the login page.
  `OIDC_ACCOUNT_LINKING` is `off` by default (an email that already has an account is refused, enforced
  by an account hook) or `verified-email`; `DISABLE_PASSWORD_SIGNUP` closes the form. A half-filled
  block fails the boot; a provider that is down only fails its button, with a readable message, as do
  a cancel at the provider and a refused link. Integration-tested against a real provider
  (`oidc-provider`, in-process) — sign-in, repeat sign-in, both linking policies, sign-out, cancel,
  closed sign-ups, unreachable provider. DEPLOYMENT.md has the provider-side setup.

- [x] **Passkeys / 2FA** *(impact medium · effort M)* — done on 2026-12-19
  The same plugin dilemma as the previous item (the `passkey`/`twoFactor` plugin vs not having it). If the OIDC
  decision is "accept a pinned plugin", this one rides along; otherwise, postpone — it blocks nothing.
  **Delivered:** it rode along. `@better-auth/passkey` and the core `twoFactor` plugin, with a **Security**
  dialog in the account menu (EN + pt-BR): add, rename and remove passkeys, "Sign in with a passkey" on the
  login page; TOTP turned on with the password and a confirming code (QR drawn as SVG from `uqr`, plus the
  key in text), a challenge after the password with "Don't ask again on this device", ten single-use backup
  codes, regeneration and turning off behind the password. Limits: the 10/min/IP `/api/auth` budget, five
  tries per challenge, a 15-minute account lockout after ten wrong codes. A cancelled WebAuthn sheet says
  so and changes nothing. Migration 0028 adds `passkey`, `two_factor` and `user.two_factor_enabled`. Tests:
  integration for both, including the 2FA step before an MCP connector's consent; e2e with Chromium's
  virtual authenticator and TOTP codes computed in the test.

- [x] **Configurable trash retention** *(impact low · effort S)* — done on 2026-07-30
  A fixed 7 days (parity). A `TRASH_RETENTION_DAYS` env read by the hourly purge job + a dynamic
  banner ("Notes in the trash are deleted after N days") — an i18n string in both languages.
  **Delivered:** a validated env (integer ≥ 1), `purgeExpiredTrash` receives the window, and the value goes out in
  `/api/meta` (`zInstanceMeta`) for the plural banner (`banner_one`/`banner_other`) in both
  languages. Documented in DEPLOYMENT.md and `.env.example`.

- [x] **Attachment storage on S3/MinIO** *(impact medium · effort M/L)* — done on 2026-12-19
  Today attachments live on disk. A storage interface (disk = default, S3 optional via env) for
  those running on ephemeral containers/wanting bucket backups. Watch out for streams on upload/download and
  for the thumb URLs with the `?v=` cache-bust (DECISIONS #24).
  **Delivered:** `lib/storage.ts` is now an interface (`write`/`open`/`stat`/`copy`/`remove`/`list`) with
  `DiskStorage` (the default, same paths and behavior, now atomic via `.part` + rename) and `S3Storage` (AWS SDK
  v3), chosen by `STORAGE_DRIVER=disk|s3` plus `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID` /
  `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` and `S3_KEY_PREFIX`, validated fail-fast in `config.ts` and by a
  `HeadBucket` at boot. Every consumer goes through it: uploads, thumbnails, the file/thumb/public-share
  routes (streamed, now with `Content-Length`; cache headers and the `?v=` bust untouched), deletion, trash
  purge, account deletion, "Make a copy" (a server-side `CopyObject`), the export zip (one object streamed at a
  time instead of `archive.file(path)`), and the daily orphan reconcile (paged listing). The bucket is private
  and only the API reads it, so authorization is unchanged (a stranger still gets 404). Quota still counts
  `attachments.size`. Import/export scratch zips stay on `STORAGE_DIR`; the scheduled backup can target the
  bucket (`BACKUP_TARGET=bucket`). `pnpm --filter @openkeep/server storage:migrate --from disk --to s3`
  (`node dist/storage-migrate.js` in the image) copies in either direction, idempotently and resumably, with
  `--dry-run`, `--verify` and a read-back SHA-256 check of every object; recovery steps are in DEPLOYMENT.md.
  Tested against a real MinIO (Chainguard's build, since MinIO no longer publishes images) in `pnpm test` and CI:
  `storage-drivers.test.ts` (the same contract on disk and S3), `attachments-s3.test.ts` (the app on a bucket),
  `storage-migrate.test.ts` (disk→S3→disk, dry run, interruption, injected failures, the CLI), and the whole
  integration suite also passes with `OPENKEEP_TEST_STORAGE=s3` (except the one disk-only mtime test).
  Known limit: the four upload routes still buffer the file (≤25 MB) because the signature check and the
  re-encode need it; everything else streams. DECISIONS #45.

- [x] **Scheduled automatic backup** *(impact medium · effort S/M)* — done on 2026-07-31
  The full JSON export already exists; schedule it via pg-boss (cron via env) writing the zip to a
  directory/S3 with rotation (keep N). DEPLOYMENT.md gains a "restore" section.
  **Delivered:** `BACKUP_CRON` (a 5-field cron) turns on a pg-boss job that writes **one file per
  account** to `BACKUP_DIR/<userId>/openkeep-<UTC stamp>.zip`, keeping the newest `BACKUP_KEEP`
  (default 7). Without the cron, the queue isn't even registered — and a malformed cron brings down the boot, because a
  job that never fires is indistinguishable from "the backups are running". S3 is left out: it's the
  neighboring roadmap item, and the backup will follow the storage interface when it exists.
  **One file per account, and it's the same file as the export:** `writeExportZip` came out of
  `runExport` and now serves both, so backup and "Export" produce the same zip — restoring is the
  import flow that already exists, not a second format nobody tests. The stamp is ISO with no
  separators (`20260731T030000Z`): alphabetical order *is* chronological order, so rotation is a
  `sort()` and not a read of mtime.
  **What the job promises when something goes wrong:** each file is written as `.part` and renamed at the
  end — a crash midway doesn't leave a truncated zip that looks like a backup, and rotation only sees
  finished files, since `.part` doesn't match the name pattern. An account that fails doesn't abort the
  round nor turn its own rotation (otherwise a repeated error would delete the good backups, one per day).
  **The honesty is in DEPLOYMENT.md:** the `pg_dump` + volume pair remains the complete
  backup. The per-account file restores notes, labels, color, pinned state and dates through `markdown/`,
  but **not** attachments (they are in the zip, the importer doesn't reattach them) nor sharing.

- [x] **More languages (es, then community)** *(impact medium · effort M)* — done on 2026-12-19
  The i18n structure is solid (EN base + complete pt-BR + a parity test). Generalize the parity test
  to N locales and add Spanish; open CONTRIBUTING to translations.
  **Delivered:** a language is now a folder plus one line. `apps/web/src/i18n/locales.ts` registers each
  locale (code, native name, date-fns locale, the date words Keep spells out), and `index.ts` loads every
  `locales/<code>/*.json` with `import.meta.glob`, so no per-file import is left to forget. The parity
  test runs against every registered language and checks the folder set, the key set, the `{{placeholders}}`,
  empty values and the plural forms each language's CLDR rules need (`Intl.PluralRules`); `_many`, which
  Spanish and Portuguese use only for exact millions, is optional, and a test proves a lookup still
  resolves without it. Spanish (`es`, all 18 namespaces, ~700 keys) is in, with the `_many` forms spelled
  with the "de" Spanish needs there. Browser detection now walks `navigator.languages` and maps regional
  tags (`es-MX` → es, `pt-PT` → pt-BR); `<html lang>` and every date helper follow the active locale. A key
  the active language lacks now logs `[i18n] missing key ns:key`, which is what the Spanish e2e walk (board,
  composer, editor, labels, settings, search, reminders, archive, trash) fails on.
  **Honest limits:** at release nothing in `es` was verified against keep.google.com; since 2026-12-22 every
  string Keep has is compared with Keep's own Spanish, and `docs/i18n/es-status.md` lists what is free
  translation, for a native reader to check. There is still no language picker (the language is the browser's), and the server and the
  service worker's push text are English-only; both are listed there as follow-ups.

- [x] **Per-user quotas** *(impact low · effort M)* — done on 2026-08-01
  For a multi-user instance: a cap on storage/attachments per account (env), a clear error on
  upload. Together with the admin panel.
  **Delivered:** `USER_STORAGE_QUOTA_MB` (without it, no cap — which is the right answer for a
  single-person instance) and **no new table**: the sum the admin panel already printed per account became
  the ruler too, in a single helper (`assertStorageQuota`) that every entry of bytes crosses. That is what
  made the feature fit in one session.
  **The account is the note owner's, not the uploader's.** An attachment a collaborator puts on my note counts
  against my cap — because billing has to use the same attribution as the accounting, otherwise the panel and
  the limit would talk about different things and the owner would read a number that isn't theirs. For the same reason
  the **trash counts**: the file stays on the volume until the purge takes it.
  **Where the cap is enforced:** the four upload routes, the drawing *replace* (which pays only the
  `new − old` difference, so redrawing something simpler never hits it), and **copy and merge** —
  duplicated bytes are new bytes, and a "make a copy" loop would be the cheapest way to
  breach the limit. The Takeout import is the only one that swallows the refusal: it skips the media that doesn't fit the
  same way it already skipped corrupted media, because tearing down a whole vault over the byte that crossed
  the line is the worst deal.
  **The refusal has its own code** (`storage_quota_exceeded`, 413) and not `payload_too_large`: to
  the caller, the two say opposite things — "send a smaller file" versus "delete something" —,
  and that is precisely why the client re-says **this one** in the reader's language (the server's detail is
  English, it has no locale). The cap comes from the cache of the usage query itself, not from parsing the
  sentence.
  **Before hitting it, the number shows up:** a "Storage" section in Settings (`GET /api/storage`,
  a tiny route of its own — usage isn't a *setting*, nothing there is patchable), with a bar that turns red
  from 90%. The admin panel prints the limit next to the totals and flags whoever is already over —
  a situation reachable with no upload at all, just by lowering the quota of an instance that has accounts in it.
  Admin isn't exempt, on purpose.

- [x] **Optional error reporting (Sentry-compatible), off by default** *(impact medium · effort M)* — done on 2026-12-19
  **What:** crashes were logs-only; an operator who runs an error tracker (a self-hosted GlitchTip, Sentry) had
  no way to hear about them. Without turning the app into a telemetry source.
  **Delivered:** `ERROR_REPORTING_DSN`. Unset — the default — there is no reporter object with a timer or a
  socket, the browser's check against `/api/meta` says no, and `/api/client-errors` answers 404; the tests
  prove no request is made. Set, it reports unhandled 5xx, failed background jobs (not webhook deliveries,
  which fail on purpose whenever a receiver is down), a crash of the process, and browser errors. **No SDK:**
  a 300-line envelope sender builds each event from an allow-list (class, scrubbed message, scrubbed stack,
  method + route template, status, release, environment) instead of an SDK's collect-everything-then-redact
  model (DECISIONS #65). Scrubbing (`@openkeep/shared`, used by both ends) removes emails, uuids, tokens,
  `key=value` credentials, query strings, quoted prose and what an ORM echoes of a failed query (the SQL and its
  parameters, i.e. the note) — best effort for free text, which the DEPLOYMENT notes say plainly. Browsers send to the
  instance (`POST /api/client-errors`), which scrubs again and forwards: no CSP change, no CORS, no endpoint
  address handed out. **Per-account opt-out:** `user_settings.error_reports` (default on), a switch in Settings
  under OpenKeep extras when reporting is configured, honoured by the browser and by the server. A dead endpoint
  costs nothing: 5 s timeout, 30 events a minute, identical errors once a minute, one log warning per five minutes,
  and the process-crash hook still exits with status 1. Tested against a local fake ingest (unit, integration
  and Playwright).

### 3.6 AI (optional, always opt-in, BYO key)

The foundation is already strong: MCP with 61 tools + PATs means **external agents already do everything** (Claude
can already summarize/organize your notes today). The items below are built-in conveniences —
all off by default, with the user's key (`ANTHROPIC_API_KEY`/OpenAI-compat via env) and
traffic going through the normal REST (the same path as MCP, DECISIONS #20).

- [x] **Audio transcription** *(impact medium · effort M)* — done on 2026-12-19
  Already mentioned in FEATURES.md's roadmap. A pg-boss job when attaching audio → searchable text on the
  attachment (same field as OCR) + a "view transcript" button. Backend: Whisper API or a local
  binary (faster-whisper) via env.
  **Delivered:** `TRANSCRIBE_URL` names any OpenAI-compatible `/v1/audio/transcriptions` endpoint
  (whisper.cpp's server with `--convert` documented as the self-hosted default; key, model,
  language and timeout configurable); the same `media-text` job transcribes each recording into
  the attachment's `text`, searched like OCR text. With extras on, "Show transcript" under the
  player shows the words, "Transcribing…", or the failure with "Try again", and editors can
  "Remove transcript" (stored as `removed`, so nothing re-transcribes it unasked). Proved against a
  real whisper.cpp server on espeak-ng pt-BR speech; e2e uses a switchable stub. DECISIONS #52;
  MATRIX MEDIA-06; `transcription.spec.ts`.

- [x] **Label suggestion** *(impact medium · effort S/M)* — done on 2026-12-19
  When saving a note with no label, suggest 1–3 existing labels ("accept" chip). Start with
  heuristics/embeddings before an LLM.
  **Delivered:** embeddings, no LLM. `GET /api/notes/:id/label-suggestions` scores each of the
  requester's labels by the mean similarity of its three nearest labelled notes and returns at most three
  above `AI_LABEL_MIN_SCORE` (0.45, tuned on `embeddinggemma`: a related label scored 0.47–0.53, unrelated
  ones 0.29–0.37). Only the requester's own labels and own board take part — a collaborator's label on a
  shared note never leaks into my chips, which the integration test pins. The open note shows them as
  "Suggested labels" chips (tap to file, ✕ to dismiss for the session), asked for after a save and three
  quiet seconds; a note closed from the composer gets its single best match as an "Add label …?"
  snackbar, since the composer is gone by then. The note's own vector is refreshed first, which sends
  nothing when its words have not changed.

- [x] **Semantic search** *(impact medium · effort M/L)* — done on 2026-12-19
  `pgvector` + per-note embeddings (a job on save), combined with FTS (RRF). Makes "that note
  about the bathroom renovation" findable without the exact word. PG 18 + extension — check
  availability in the Docker image.
  **Delivered:** without pgvector — the check answered no: the stock `postgres:18` image lacks it and
  migrations run at boot on every install, so vectors sit in a `bytea` column (`note_embeddings`, with
  model, dimension and content hash) and the server computes cosine over the requester's own candidate
  notes, then fuses that ranking with FTS by reciprocal rank (`/api/search?semantic=true`). The indexer
  listens on the realtime stream, so every route that publishes a content change re-embeds the note
  through a debounced `stately` pg-boss job; a 10-minute sweep catches imports, model changes and new
  opt-ins, and `ai:reindex` runs it to the end. Measured against local Ollama (`embeddinggemma`):
  "bathroom renovation" finds "Reforma do banheiro" (Portuguese, no shared word), "vacation abroad"
  finds "Trip to Lisbon", "gardening" finds "Plant care", "xylophone concert" finds nothing. A shared
  note is found by every member who opted in when its owner did; other accounts never appear;
  protected notes are never sent. OCR and transcript text join through `extraTextSources`.

- [x] **Summarize / generate title** *(impact low · effort S/M)* — done on 2026-12-19
  A button in the note menu for long notes; writes to the body/title via a normal PATCH (undoable).
  **Delivered:** "Summarize note" (text notes) and "Suggest a title" in the editor's More menu and the
  phone sheet, from 200 characters, for anyone who can edit. `POST /api/notes/:id/ai` only proposes; a
  review dialog shows the text (Cancel aborts the request upstream, "Try again" re-asks), and applying
  goes through the editor — the title as a field-history step, the summary as TipTap paragraphs on top
  of the body — so the editor's undo reverts it and the normal autosave PATCH, version history and
  realtime carry it. Applying deliberately waits for the autosave debounce: flushing at once let the
  remote merge write the server's older body back over the new paragraphs. Hidden when no chat model
  is configured; provider failures read "The AI provider isn't answering". With `qwen3:4b` on Ollama a
  title took ~37 s on a cold model and a summary ~5 s warm.

- [x] **"Help me create a list"** *(impact low · effort S/M)* — done on 2026-12-19
  Parity with Gemini in Keep for Android: prompt → a ready checklist in the composer. Already listed in
  FEATURES.md as optional.
  **Delivered:** as an OpenKeep extra, not as parity: Gemini's list help belongs to Keep for Android and
  Workspace, and keep.google.com offers a regular account nothing of the kind, so it appears only with
  extras and the AI opt-in on. A sparkle button on the composer's collapsed bar opens "What's the list
  for?"; `POST /api/ai/list` returns a title and up to 50 items (JSON asked for, a bulleted answer
  accepted too, since small local models ignore formats), which become an ordinary list draft — edit
  it, close to keep it (a normal note create), or Discard. The request travels alone: no note is read.
  `qwen3:4b` drafted a 14-item mountain camping list in 18 s and a Portuguese barbecue list in 25 s.

---

## 4. Evaluated and discarded (for now)

Recorded so we don't rehash it from scratch. Reopen only with real demand.

**Reassessed on 2026-12-19** against Keep web and against what the project commits to. Two kinds of
evidence, kept apart: *documented* is the Google Keep Help Center, computer tab, read in pt-BR and en
(33 articles per language, answers `support.google.com/keep/answer/<id>`); *observed* is keep.google.com
itself on 2026-12-19: the reminder menu offers only "Later today", "Tomorrow", "Next week" and
"Pick date & time" and says reminders are saved in Google Tasks; the note's More menu has "Copy to Google Docs";
there is no vault and no math feature on the web. "Commitment" means a roadmap item, a FEATURES entry or a
PARITY row that promises it. The Help Center coverage that backs this section is in the MATRIX rows named below.

Each entry keeps the original 2026-07 reasoning, then states its state today.

- **End-to-end encryption (E2EE)** — incompatible with the heart of the product: FTS in
  Postgres, thumbnails, SSRF-safe link previews, ts_headline, server-side MCP. Joplin pays this
  price by giving up server-side search. A realistic path if it ever matters: a separate E2EE "vault"
  for sensitive notes (no search/preview). Item 3.3 "PIN" covers the common use case.
  **Reassessed 2026-12-19 — still out of scope.** *Keep web:* no vault and no encryption feature (observed;
  none of the 33 Help Center articles describes one). *Documented:* the Help Center says a Keep note
  shared in Google Messages is hosted by Google Keep under Google's terms, not covered by the end-to-end
  encryption of chat messages (article 18080385). *Project:* not a commitment. The shipped answer is "Protect note" (3.3, PARITY): hidden, not
  encrypted. The reasons above still hold, and there is no Keep behavior to match.
- **Math functions in notes** (Apple Notes does it) — outside the product's character.
  **Reassessed 2026-12-19 — still out of scope.** *Keep web:* no math feature (observed; none in the Help
  Center). *Project:* not a commitment; it came from the research on what Keep lacks and Apple Notes has
  (see the research sources), not from anything Keep does.
- **Location-based reminders** — Keep itself discontinued them; FEATURES.md already marks it out of
  scope.
  **Reassessed 2026-12-19 — still out of scope, and now with evidence.** *Keep web:* the reminder menu has no
  place option (observed). *Documented:* the reminders article (3187168), computer and Android tabs, lists
  time and recurring reminders only, and says a reminder can be checked in Google Tasks, Google Calendar and Keep; the one trace of
  places is "location" among the fields of exported Google Reminders data (9843407), i.e. old data, not a
  control. "Discontinued" is our reading of that silence: no Help Center page says it. *Project:* not a
  commitment; FEATURES "Out of scope" says so. Pointers: MATRIX REM-01..04.
- **Native apps (stores)** — the bet is PWA + a mobile layer (DECISIONS #23). Reevaluate a Capacitor
  wrapper only if the share target (3.4) isn't enough.
  **Reassessed 2026-12-19 — still out of scope; nothing on the web to match.** *Keep web:* Keep's native apps
  exist (the Help Center has Android and iPhone/iPad tabs), but what only they offer is not on the web:
  the Android home-screen widgets (13302793), Keep Notes in Google Messages (18080385, Android only),
  Gemini lists and titles (15222789, 14626262, Android and Pixel, the list feature ends in January 2027) and
  voice notes (17499364, Android). *Project:* not a commitment; the PWA, its share target and manifest
  shortcuts (3.4) and the phone layout (DECISIONS #23, #41, MATRIX EXT-11) stay the answer.
- **Google integrations (Docs/Calendar/Assistant)** — out of scope by definition.
  **Reassessed 2026-12-19 — split, and the entry's premise no longer holds.** The "by definition" was reversed for two
  hooks that Keep web itself has, for instances whose operator configured a Google client: *Copy to Google Docs*
  (observed in Keep's More menu; documented in 6320648) and *reminders in Google Tasks* (observed: the reminder menu
  says so; documented in 3187168). Both are **implemented** (3.4, done on 2026-12-19; DECISIONS #54; MATRIX
  GOOG-01..05). Still **out of scope**, each with its row: Google Calendar (Keep web has no Calendar control
  of its own; the Help Center only says a reminder can be checked in Calendar, and OpenKeep's Tasks sync
  already puts the due date in Google Tasks; its own .ics feed is an extra), Assistant and Gemini (documented only on mobile: voice notes,
  lists, titles), the Google apps side panel and "Save to Keep" in Docs and Slides (documented in 106237 and
  7298487; GOOG-06, GOOG-07), Family groups and Google Groups (7313121, 6101196; SHARE-05, SHARE-03).
  *Project:* the two hooks are commitments kept (FEATURES "Google integrations"); nothing else here is.
- **CORS/cross-origin API** — never (DECISIONS #8); external integrations use a server-to-server PAT.
  **Reassessed 2026-12-19 — still never.** *Keep web:* nothing to match; the 33 Help Center articles describe no
  API or cross-origin use. *Project:* a security decision, not a
  parity one, and not a commitment to revisit: integrations have the PAT, MCP and signed webhooks, and the
  browser extension works without CORS (Chrome sends `Sec-Fetch-Site: none`, ROADMAP 3.4, DECISIONS #42).

---

## 5. Suggested order of attack

The official status is the checkbox up above; this is just the recommended queue (impact ÷ effort):

1. ~~**Sub-labels/folders** (3.2)~~ — shipped on 2026-08-05 (see below). The queue is now empty.
2. ~~**Simple tables** (3.1)~~ — shipped on 2026-08-03 (see below).
3. ~~**Per-user quotas** (3.5)~~ — shipped on 2026-08-01 (see below).

Section 1.2 is closed: roving tabindex and `/metrics` shipped in the 2026-07-31 round, and grid virtualization
was already in the code without being marked. With session undo/redo (2026-08-03), only
offline media is left there.

**Saved searches** shipped along with them (2026-07-31): they were the cheap item the operators unblocked.

The former item 1 in the queue — **read-only permission when sharing** — shipped on 2026-07-31 and landed on the
chokepoint as foreseen: no route gained a second check, just one more level.

**Public link** shipped right behind it (2026-07-31), and was #2 in this queue. The prediction that it would be
"the account-less version of `viewer`" wasn't borne out in the code: `viewer` is a level *inside* the
chokepoint, and the link is the opposite of that — a route with no session at all, serving a projection of the note
(`zPublicNote`) instead of the `FullNote`, precisely because there is no user to read per-user state
from. The two features meet only in the UI, in the same sharing dialog.

**Audio recording** shipped on 2026-07-31: it was the only high-impact item whose entire infrastructure
was already in the repo (`kind='audio'`, player, sniffer) — what remained was the recorder and a route.
Section 2 now only has OCR, "Things", native masonry and full offline.

**Linking notes** shipped together with it (2026-07-31), and was the former #2 in this queue. It confirmed the bet that
justified it: the link fits in an anchor with the deep link that already existed, so no table,
column, attribute or route was born — the server only learned to let one form of relative href through.
Does that change the cost of item 3.1 **text and checklist in the same note**? No: it is still
the one-checklist-per-note model, not a lack of vocabulary in the body.

**Attach any file** shipped on 2026-07-31. It wasn't in the queue of three, and it shipped for precisely
the reason audio recording did: almost everything already existed (attachments table, storage, magic-bytes
sniffer, copy, export, public projection), so the delivery was one column, one route and one chip. What
the item forced us to decide was the allowlist — a signature doesn't tell `.docx` from `.zip` —, and the
answer became DECISIONS #31. Does that change the queue? No: **sub-labels/folders** is still #1, and
PDF preview stays deferred (a same-origin iframe is the opposite of the `Content-Disposition: attachment` this
delivery chose — when it comes, it will be a new decision, not a continuation of this one).

**Note templates** shipped on 2026-08-01, also outside the queue of three and for the same reason as the two
before: almost everything already existed. Note copy, `PATCH /state` and the corpus filtered on the client
were already exactly the feature's three pieces, so what was left was one column and one exclusion stated
in a single place (`onBoard()`). Does that change the queue? No — and it's worth recording what the item **didn't** decide:
the shelf is flat, so it isn't a rehearsal for **sub-labels/folders**, which is still #1
and still needs `parent_id` and a tree in the sidebar.

**Admin panel** shipped on 2026-08-01 and was #2 in this queue. What it forced us to decide wasn't
any route but *where power lives*: administering became an env (`ADMIN_EMAILS`), not a column, and the
only new row in the database is the one the panel writes (`instance_settings.signup_enabled`) — it became
DECISIONS #32. The neighboring item **per-user quotas** got cheap as a result: disk usage per account
is already computed and shown, so only the cap and the upload refusal are missing. Does that change the queue?
**Sub-labels/folders** is still #1, and still needs `parent_id` and a tree in the sidebar.

**Per-user quotas** shipped on 2026-08-01, the day after the admin panel and for exactly the reason
foreseen there: disk usage per account was already computed, so the cap and the refusal were what was missing. What the
item forced us to decide wasn't where to check but **whose account it is** — the note owner's, so that
billing and accounting are the same thing —, and that copy and merge pay too, otherwise the limit
would have a two-click back door. It became DECISIONS #33. Does that change the queue? **Sub-labels/
folders** is still #1, and the queue now has only it and **simple tables**.

**Outgoing webhooks** shipped on 2026-08-01, the same day as quotas and also outside the queue of the two:
they were chosen as the highest-impact item that **closed entirely within a session** — an all-new
surface, colliding with nothing standing. What it forced us to decide wasn't where to hook in (`publishToUsers`
was already the point foreseen here) but **what crosses the boundary**: twenty internal events
become seven, because a name said to a stranger's n8n is a promise, whereas a name said to
our own client is code that travels along. It became DECISIONS #34. Does that change the queue?
**Sub-labels/folders** is still #1, with **simple tables** behind it.

**Simple tables** shipped on 2026-08-03 and were #2 in this queue. What the item forced us to decide
wasn't the parser (the `|---|` was foreseen here) but **who defines the scope of an editor
feature**: the serializer, not the UI. Markdown doesn't write merges, widths or alignment, so
none of that exists — and the cost of keeping that promise was a new invariant (every table is
rectangular, `fixTables` on every transaction), not an exception in the sanitizer. It became DECISIONS #37.
Does that change the queue? **Sub-labels/folders** is left alone at the top, and section 3.1 now only has
text+checklist in the same note — the item that bumps into the one-checklist-per-note model, not into the
body's vocabulary.

**Sub-labels/folders** shipped on 2026-08-05 and had been #1 in this queue since it existed. The
prediction made here — that the item needed `parent_id` and a tree in the sidebar — was confirmed and was
the cheap part. What it forced us to decide was **who identifies a label**: per-level uniqueness
(without which there are no two "Ideas" in different folders, which is the point) takes that role
away from the name and gives it to the **path**, and then every surface that resolved by name — route, `label:`,
`GET /notes?label=`, six MCP tools, markdown front matter — had to learn to read
`Work/Clients/ACME`. It became DECISIONS #39. And it confirmed the reading recorded in **note
templates**: that flat shelf was no rehearsal for this.

Does that change the queue? The queue of three is **over** — all three shipped. What remains in section 3.1 is
text+checklist in the same note, which bumps into the one-checklist-per-note model; the rest is
spread across the other sections with no obvious #1.

After that, reevaluate: mixed text+checklist (L), OCR/transcription, OIDC SSO (a decision in
DECISIONS first).

---

## 6. How to maintain this doc

- Completed → `[x]` with a date. A parity item → reflect it in PARITY.md; a new divergence → a 🔀
  line in PARITY.md and, if there is a relevant technical decision, an entry in DECISIONS.md.
- A new item → goes into the right section with **What/How**, impact and effort.
- Changed your mind → move it to section 4 with the why (nothing disappears from the doc).
- Small commits per item (`feat:`/`fix:` — semantic-release handles the version); run
  `pnpm check && pnpm test` (and e2e when web changes) before marking it done.

## Research sources (2026-07)

- Android Police — [6 basic features Keep is missing](https://www.androidpolice.com/google-keep-missing-features-annoy-me/)
  (collapsible headers/mixed checkbox, web formatting, image in the middle of text, math,
  protecting a note, sharing by link/PDF)
- Tom's Guide — [in-note search after 13 years](https://www.tomsguide.com/computing/mobile-apps/google-keep-is-finally-adding-a-feature-thats-been-missing-for-13-years)
- XDA — [I went to Notion/Obsidian/Evernote and came back to Keep](https://www.xda-developers.com/i-used-notion-obsidian-and-evernote-only-to-go-back-to-google-keep/)
- Medium (Kurtis Redux) — [from Keep to Obsidian: information architecture](https://kurtis-redux.medium.com/from-google-keep-to-obsidian-its-not-complex-features-that-end-the-chaos-it-s-simple-6c093ea21d2d)
- Android Police — [I swapped Keep for Obsidian](https://www.androidpolice.com/moved-notes-to-obsidian-didnt-regret-leaving-google-keep/)
- CrossCardsNotes — [why users struggle with Keep/OneNote/Obsidian/Notion](https://crosscardsnotes.com/why-users-struggle-with-google-keep-onenote-obsidian-and-notion-and-how-crosscardsnotes-solves-it/)
- Edivaldo Brito (BR) — [Keep's improvements aren't enough](https://www.edivaldobrito.com.br/as-melhorias-do-google-keep-nao-sao-suficientes-para-mudar-minha-opiniao-sobre-o-app/) (folders, formatting, organization)
- Jornal em Destaque (BR) — [Apple Notes features that inspire envy](https://www.jornalemdestaque.com/tecnologia/eu-uso-o-google-keep-todos-os-dias-mas-esses-recursos-do-apple-notes-ainda-me-deixam-com-ciumes/580398/)
- GitHub — [keep-it-markdown](https://github.com/djsudduth/keep-it-markdown) and
  [remarkable-googlekeep](https://github.com/sasindumendis/remarkable-googlekeep) (demand for
  markdown in Keep), official thread [Support markdown for Google Keep](https://support.google.com/docs/thread/4828335?hl=en)
- Joplin — [E2EE and self-hosted sync](https://joplinapp.org/) (reference for the E2EE × search trade-off)
