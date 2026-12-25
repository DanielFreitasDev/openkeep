# LEARNING.md — project knowledge base

Read the entries related to your task. Details live in `docs/learning/`; the format and the maintenance procedure are in `docs/guides/CONTEXT.md` Parts 3–6.

## Bugs and fixes

- [Writes to one note are ordered, and no-op saves are dropped](docs/learning/bug-offline-writes-ordered-per-note.md) — every write goes through the note's queue (`lib/note-queue.ts`); a lost request is resent in place, a 401 waits for the sign-in, a refused one is rebuilt from the screen.
- [Shortcuts on Enter must leave focused controls alone](docs/learning/bug-enter-swallowed-by-shortcuts.md) — the grid's bare Enter swallowed every focused link and button; keys pressed in an open menu are the menu's.
- [Authenticate WebSockets in preValidation](docs/learning/bug-websocket-auth-before-upgrade.md) — `@fastify/websocket` upgrades inside the handler; checks there come too late.
- [Unstable refs and draggable cards swallow clicks](docs/learning/bug-unstable-ref-and-drag-eat-clicks.md) — inline ref callbacks, or an icon's markup rebuilt on render, detach what is pressed mid-click.
- [A drag preview must show only drops the order can deliver](docs/learning/bug-drag-preview-must-match-drop.md) — reuse `slotUnder`; index math must lift the dragged row out first.
- [The editor's hidden body must not write while the note is a list](docs/learning/bug-hidden-editor-wrote-list-body.md) — TipTap behind a checklist saved `<p></p>` over the body.
- [Keep the editor's dialog `trap-focus`, or Base UI restores the page lock](docs/learning/bug-scroll-lock-base-ui-restore.md) — Base UI's own lock saved ours and left the board unable to scroll.
- [A Postgres timestamp read into a JS Date loses its microseconds](docs/learning/bug-timestamp-microseconds-through-js-date.md) — compare copied stamps at millisecond precision, or the embedding sweep never ends.
- [Do not flush the autosave right after a programmatic edit](docs/learning/bug-editor-flush-reverts-programmatic-insert.md) — the remote merge wrote the old body back over an applied AI summary.
- [A wall time that does not exist must be read with the offset before the gap](docs/learning/bug-wall-time-in-dst-gap.md) — `wallToUtc` put DST-gap times an hour early (and on the wrong day in São Paulo); RFC 5545 rule now pinned by tests.

- [Drizzle's pooled transaction recycled broken connections and leaked slots](docs/learning/bug-drizzle-transaction-keeps-broken-connection.md) — patched `drizzle-orm`; `BEGIN` in the `try`, release with the error, an `error` listener on the checked-out client.
- [Ctrl+Shift+O moves a list item down, Ctrl+Shift+P up](docs/learning/bug-move-item-shortcut-direction.md) — OpenKeep had it reversed; o is "next", p "previous", as Keep's help and Keep do.
- [A view that closes on a missing note must wait for the server](docs/learning/bug-deep-link-closed-on-local-copy.md) — the device's copy can predate a note made elsewhere; use `useNotesCorpus().settled`, not `isSuccess`.
- [A search box fed straight from the address drops fast keystrokes](docs/learning/bug-search-box-drops-keystrokes.md) — keep a local draft; ignore late echoes of what was typed.
- [The body's last Ctrl+Z also undid a title edit](docs/learning/bug-body-undo-took-a-field-step.md) — ProseMirror prevents the key even with nothing to undo; decide in the capture phase.
- [What was typed right after a formatting button was lost](docs/learning/bug-format-button-kept-focus-a-frame.md) — TipTap's `focus()` is a frame late; start toolbar commands with `chainFromCaret`.
- [Opening a note or another device's edit must not enter the Undo history](docs/learning/bug-empty-body-merge-bogus-undo.md) — seed and merge the body through `lib/body-state.ts`; even a no-op `setContent` is a step.
- [Ctrl+Shift+8 pressed twice raced the server's answer](docs/learning/bug-keyboard-toggle-raced-the-server.md) — aim a server-backed toggle at its pending target; announce only the real flip.
- [What another page is still writing, or sending, is not something it left behind](docs/learning/bug-open-draft-restored-by-another-tab.md) — a second tab made a note of a half-written draft and sent queued words twice; everything stored names its page, and `takeOver` (`lib/page.ts`) succeeds only when that page is gone.
- [What is typed while a save is on its way was typed on that save's text](docs/learning/bug-typed-during-a-save-was-doubled.md) — it named the text before, so the merge kept the first save's words twice; hold the first save back in tests.
- [The highlighter darkened the inside of bends, more so on a busy machine](docs/learning/bug-highlighter-darkened-inside-bends.md) — measure a bend by its inner edge, not by the sum of its turns; feed ink code uneven event times.
- [A list asked for before a write and answered after it takes the write back](docs/learning/bug-late-list-took-writes-back.md) — `awaitList` keeps what changed meanwhile; React Query does not.
- [Six ways the drawing editor lost ink](docs/learning/bug-drawing-editor-lost-ink.md) — never save what has not loaded, version addresses whose answer changes, give back what an abandoned gesture did.
- [A version belongs to who wrote it, not to who replaced it](docs/learning/bug-version-filed-under-next-editor.md) — and what is no edit must not move `updated_at` or `last_edited_by`.
- [A sync that mirrors a reminder must hear about the note too](docs/learning/bug-google-task-outlived-its-note.md) — trash, merge, leave and restore call `googleTasksMirror(...).note`.
- [An RRULE's first day, its UNTIL, and rules that never match](docs/learning/bug-recurrence-first-day-and-until.md) — the day it was set on may be no occurrence; `UNTIL` is an instant in UTC; `rrule` without a limit stops the server.
- [Open an account's Android database through one shared Store](docs/learning/bug-android-two-stores-one-file.md) — two `SQLiteOpenHelper`s on one file race in `onCreate` and close the app; use `Store.of`.
- [A listener that swipes a card must cancel the card's own touch](docs/learning/bug-android-swipe-also-clicks.md) — a quick swipe also opened the link; use `Swipe`.
- [Insets can make a view inside an AndroidView ask for a layout nobody does](docs/learning/bug-android-insets-lost-under-compose.md) — the board stayed empty; pass the request on to Compose's holder.
- [Every sync drew all cards anew](docs/learning/bug-android-board-rebound-at-every-sync.md) — cards are compared by identity; `renewed()` keeps the objects that did not change.
- [A drawer that is restored open tells nobody](docs/learning/bug-android-restored-drawer-and-back.md) — on Android 8 to 12 Back left the app after a turn; ask `isDrawerOpen` after the restore.
- [The drawer took long touches near the edge of an open note](docs/learning/bug-android-drawer-over-an-open-note.md) — lock it while something covers the board; add its `BackHandler` last.
- [The items of a list were lost when it was text in between](docs/learning/bug-android-list-items-lost-over-text.md) — the server gives them new ids each time; follow `Account.itemId` to the end.
- [Keys reached the board under an open note](docs/learning/bug-android-focus-under-an-open-note.md) — use `ViewGroup.reachable`; Compose clears the focus on Back.
- [The first reminder after an update did not ring](docs/learning/bug-android-reminder-lost-after-update.md) — ask for state that begins lazily before deciding by it; test updates over the published version.
- [Turning the device closed the screen of a note's people](docs/learning/bug-android-screen-closed-by-a-turn.md) — the notes are read again after a turn; a missing note means nothing while `loading`.
- [A lost answer made one's own words pass for somebody else's](docs/learning/bug-android-lost-answer-doubled-words.md) — the base remembers what was sent last; new items are found by the id in their position.
- [Only a note that was just made may go for being blank](docs/learning/bug-android-old-blank-note-deleted.md) — closing an old empty note deleted it for good.
- [Whoever went on writing took back what somebody else had just changed](docs/learning/bug-android-news-taken-back-while-writing.md) — an edit is compared with the version that was on the screen; hand `save` both.
- [The bar for chosen notes was out of sight](docs/learning/bug-android-selection-bar-out-of-sight.md) — bring an app bar back before its scroll flags go; a hidden child with flags keeps it dark.
- [Undo put an archived note at the top](docs/learning/bug-android-undo-lost-the-place.md) — the server moves a note up unless it is told the place; `Position.kt` decides.

## Environment, dependency and library gotchas

- [GitHub can skip missing release files](docs/learning/gotcha-missing-release-assets.md) — verify required assets before pushing the version commit.
- [`pnpm test -- <pattern>` runs the whole suite](docs/learning/gotcha-pnpm-test-double-dash.md) — pass the Vitest pattern without `--`.
- [Running a production build locally](docs/learning/gotcha-local-production-run.md) — restart after rebuilds, use localhost, pin the locale; e2e with port 3000 taken.
- [The strict CSP exists only in production](docs/learning/gotcha-production-csp-not-in-dev.md) — inline scripts, `blob:` and inlined `data:` fonts work in Vite dev and break in the served build.
- [The service worker must not answer /api navigations, nor keep errors](docs/learning/gotcha-service-worker-api-navigation.md) — the app-shell fallback swallowed OAuth callbacks; a `cacheWillUpdate` of our own must ask for the 200 itself.
- [Editor popovers must hand the caret back synchronously](docs/learning/gotcha-editor-popover-focus-handoff.md) — focus sits on `<body>` for a frame and keystrokes vanish.
- [Imports keep their timestamps; sharp must tolerate phone JPEGs](docs/learning/gotcha-import-timestamps-and-sharp-failon.md) — `touchNote: false` and `failOn: 'none'`.
- [Measure images on the stored bytes, after rotation](docs/learning/gotcha-image-size-after-exif-rotation.md) — EXIF-rotated photos and animated GIFs report a size nobody sees.
- [Upgrading the pinned dependencies has three traps](docs/learning/gotcha-dependency-upgrade-2026-12.md) — dedupe ProseMirror after TipTap, zod 4.6 date-times need seconds, better-auth 1.7 moved `mcp`.
- [Measure Keep's layout scrolled to the top, with scrollbars hidden](docs/learning/gotcha-measuring-keep-layout.md) — restored scroll offsets and window-sized boxes skew side-by-side numbers.
- [Restart Vite when a new CSS variable will not apply in dev](docs/learning/gotcha-vite-stale-tailwind-css.md) — the JS-wrapped app.css can go stale under HMR churn; never edit web files during an e2e run.
- [Repeated local e2e runs trip the export rate limit](docs/learning/gotcha-e2e-export-rate-limit.md) — five exports a day per IP, in the API's memory; a 429 makes the export test time out, so restart the API.
- [Chrome keeps subpixel text in a popup only over an opaque background of its own](docs/learning/gotcha-chrome-subpixel-text-layers.md) — modal backdrops, shadows, round clips, a rounded background box, half pixels and a layer (also for later cards) turn text greyscale; gradients dither per layer; capture hover with `(hover: hover)`.
- [Adding smtp-server and mailparser has three traps](docs/learning/gotcha-inbound-email-dependencies.md) — pnpm whitelists brand-new releases past the age gate, the default STARTTLS certificate's key is public, and both ship their own types.
- [Tailwind 4's `leading-normal` is 1.5, not CSS `normal`](docs/learning/gotcha-tailwind-leading-normal.md) — use `leading-[normal]` where Keep's line-height reads normal.
- [A value returned from a Vitest hook is called as its teardown](docs/learning/gotcha-vitest-beforeeach-return-is-teardown.md) — `beforeEach(() => mock.mockReset())` calls the mock after each test; use a block body.
- [Renaming a roadmap item changes its parity uid unless pinned](docs/learning/gotcha-parity-roadmap-rename.md) — add the new slug to `overlay.json` `roadmapUids`.
- [OCR language order and speech-model size decide accuracy](docs/learning/gotcha-media-engine-accuracy.md) — the first Tesseract pack is primary (`por` first keeps `ã`/`ç`); test whisper with `small` and a language.
- [The snackbar is silent while the editor dialog is open](docs/learning/gotcha-snackbar-silent-under-modal.md) — the modal hides it from assistive tech; announce in the dialog's live region too.
- [Better Auth's Google provider hardcodes Google; tests reroute fetch to a fake](docs/learning/gotcha-google-endpoints-and-fake.md) — `GOOGLE_TEST_ORIGIN` + `apps/server/test/fake-google.ts`; the e2e API needs `GOOGLE_ENV`.
- [A Playwright file filter is matched against the absolute path](docs/learning/gotcha-playwright-filter-matches-path.md) — `playwright test google` ran every spec in `openkeep-wt/google`; filter on `google\.spec`.
- [Local AI models: reasoning tokens, slow first calls, per-model thresholds](docs/learning/gotcha-local-reasoning-models-and-embedding-thresholds.md) — qwen3 always thinks; measure similarity floors per embedding model.
- [Zod 4 probes eval, which Firefox reports under the strict CSP](docs/learning/gotcha-zod-eval-probe-csp.md) — `lib/zod-csp.ts` makes it jitless; keep it main.tsx's first import.
- [`display: grid-lanes` support](docs/learning/gotcha-grid-lanes-support.md) — WebKit yes, Chromium behind a flag (`chromium-lanes` project), Firefox no.
- [React Query assumes "online" until the browser fires an event](docs/learning/gotcha-react-query-starts-online.md) — seed `onlineManager` from `navigator.onLine`, or an offline cold start drops the restored outbox.
- [In the pwa e2e project, the API refuses sign-out (403)](docs/learning/gotcha-e2e-preview-sign-out-403.md) — the preview port is not a trusted origin; stub the route to test the local half.
- [Playwright route globs match the query string too](docs/learning/gotcha-playwright-route-glob-query.md) — end globs with `*` when a URL can carry `?…`.
- [Testing the browser extension: permission prompt, menus, headless](docs/learning/gotcha-extension-e2e-prompt-and-headless.md) — the e2e uses a test build with granted hosts and exposed handlers; `channel: 'chromium'` for headless.
- [A missing translation falls back to English without a sound](docs/learning/gotcha-i18n-silent-english-fallback.md) — the missing-key warning, the parity test and the optional `_many` plural form.
- [Keep's text hides look-alike characters; Playwright's name match cannot see them](docs/learning/gotcha-literal-text-parity.md) — U+202F before AM/PM, U+00A0, U+2019; read names from Chrome's AX tree and compare with `text-compare.mjs`.
- [`outline-none` plus `focus-visible:outline-2` draws no ring in Tailwind 4](docs/learning/gotcha-tailwind-outline-none-hides-focus-ring.md) — the style stays `none`; drop `outline-none`.
- [MinIO no longer publishes images; tests use Chainguard's build](docs/learning/gotcha-minio-images-not-published.md) — `minio/minio` and quay.io no longer pull; `cgr.dev/chainguard/minio:latest` does.
- [AWS SDK v3 defaults and S3-compatible servers](docs/learning/gotcha-s3-compatible-servers.md) — `WHEN_REQUIRED` checksums, path-style, endpoint validation, the release-age gate.
- [Better Auth 1.7's OAuth provider has five traps for an MCP server](docs/learning/gotcha-better-auth-17-oauth-provider.md) — `disableJwtPlugin` for revocable tokens, `_v2` tables, the Basic shim, cookie POSTs need Origin, HTTPS-only resource.
- [A cancelled passkey sheet is NotAllowedError; e2e needs the port variables](docs/learning/gotcha-webauthn-cancel-and-e2e-ports.md) — map `ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY` to "cancelled"; unexported ports reuse another checkout's stack.
- [Testing the drawing editor's chrome has five traps](docs/learning/gotcha-drawing-chrome-testing.md) — new tips are pre-dismissed, Tailwind alpha computes to oklab, the hover wrapper holds the opacity, a Base UI menu closes on its own sibling button.
- [Driving Keep's drawing page has four traps](docs/learning/gotcha-measuring-keep-drawing-page.md) — the tool in hand toggles its panel, a spare Escape saves a blank drawing, one DevTools client per browser, the outline is the pointer's.
- [Clean test strokes hide how Keep's ink works](docs/learning/gotcha-keep-ink-model.md) — a spring model; ruled lines fit wrong models too, so replay a trembling, looping stroke.
- [Checklist items are contenteditable fields, not textareas](docs/learning/gotcha-contenteditable-list-items.md) — assert with `toHaveText`; Enter arrives as `beforeinput`; the DOM is written only when it disagrees.
- [A list's body may be a blank `<p></p>`; only text makes a mixed note](docs/learning/gotcha-list-blank-body-leftover.md) — use `isMixedNote`/`isBlankBody`, never `bodyHtml !== ''`.
- [`turbo run dev` drops the checkout's port variables](docs/learning/gotcha-turbo-dev-drops-port-variables.md) — strict env mode; start a second checkout's stack with `--env-mode=loose`.
- [Regenerating an unpublished migration leaves the dev database behind](docs/learning/gotcha-regenerated-migration-dev-db.md) — Drizzle matches by journal timestamp; undo the old row on your own dev DB only.
- [Keep centres a tooltip with its whole-pixel width, so bubbles land on half pixels](docs/learning/gotcha-keep-tooltip-placement.md) — `left = centre − offsetWidth/2`, unrounded; the Google bar's own tips wait ~545ms, 4px lower, 8px off the edge.
- [The Icon's `.msym` rule beats Tailwind's display utilities](docs/learning/gotcha-unlayered-msym-beats-tailwind.md) — unlayered CSS wins; toggle `hidden`/`peer-*:flex` on a wrapper span.
- [Where Base UI puts a popup, and where Keep does](docs/learning/gotcha-base-ui-rounds-popup-position.md) — whole pixels, placed again at every change, pulled back to its button by `shift`, and `autoFocus` before it is placed throws the page to its top.
- [Starting containers aborts Chromium's requests mid-run](docs/learning/gotcha-docker-churn-aborts-chromium-requests.md) — `ERR_NETWORK_CHANGED` breaks local e2e ("Failed to fetch dynamically imported module") while Testcontainers runs; keep e2e and integration tests apart.
- [Error messages quote user content, so scrubbing patterns alone leak it](docs/learning/gotcha-error-report-free-text.md) — empty quoted prose and ORM query echoes before an error report leaves.
- [A process listener for crashes replaces Node's exit-on-crash default](docs/learning/gotcha-node-crash-listeners.md) — flush briefly and `exit(1)` by hand; install only with reporting on.
- [Keep's narrow window cuts its notes and does not scroll](docs/learning/gotcha-narrow-440-viewport-and-scrollbars.md) — `scrollTo` works on a page nobody can scroll: ask with a real wheel or key.
- [One tip band at a time, a different one an hour later](docs/learning/gotcha-two-tip-bands-share-got-it.md) — give a tip test its tip alone; wait for a menu before asserting what it lacks, or Escape closes the note.
- [A hover shadow cast by an opaque box darkens its rounded corners](docs/learning/gotcha-shadow-corners-opaque-box.md) — Keep casts the card's from a transparent box under it; so does the grid's wrapper (`cardShadowClass`).
- [Measure Keep on touch with emulation on before load and a CDP touch hold](docs/learning/gotcha-keep-touch-measurement.md) — Keep hides card controls until focus; a tap and a long press both open the note.
- [Keep's Things need a named work for Books, Movies, Music and TV](docs/learning/gotcha-keep-things-named-works.md) — medium-only notes get nothing on Keep; the held-out set disagrees word for word, so it stays a declared deviation.
- [The Play services font provider serves Keep's Google Sans to any app](docs/learning/gotcha-android-play-font-provider.md) — one certificate per set; never bundle or copy; Product Sans is not served.
- [Record Android motion at a 10x animator scale](docs/learning/gotcha-android-motion-capture.md) — slow OpenKeep with `--ef motionScale 10`, record with `adb emu screenrecord`; divide times by 10.
- [Moving Android to material3 1.5 has five traps](docs/learning/gotcha-android-material3-15-upgrade.md) — AGP 9.1+ and SDK 37.1, `scaleToBounds`, LocalResources lint, SwipeToDismissBox `onDismiss`, apksigner 37 output.
- [The Android lab suite exceeds 10 sign-ins a minute](docs/learning/gotcha-android-lab-sign-in-rate-limit.md) — SyncTest runs in its own window.
- [Keep Android's editor layout changes with its remote flags](docs/learning/gotcha-keep-android-remote-layout.md) — Collaborator moved into the header, Reminder into the more menu.
- [Playwright role locators still see an inert subtree](docs/learning/gotcha-inert-is-not-hidden-to-playwright.md) — pair `inert` with `aria-hidden` for a surface kept under another; don't clear focus-return state in an effect cleanup.
- [Keep's JS bundles are minified per language](docs/learning/gotcha-keep-bundle-strings-per-locale.md) — read localized strings by identifier-free code anchors, save the sources in the language window; the viewer is English everywhere.
- [Keep's own script is the most precise reference; live probes have traps](docs/learning/gotcha-keep-script-and-live-probes.md) — script-made drags and `.click()` mislead, Trusted Types, inner spans hide underlines.
- [Keep orders a note's pictures by a sort value before their dates](docs/learning/gotcha-keep-picture-order.md) — the web adds at the end; a phone's note shows the newest first.
- [IndexedDB writes right before a reload need `tx.commit()`](docs/learning/gotcha-indexeddb-commit-before-reload.md) — five of eight were lost without it.
- [React Query mutations: vanishing callbacks, endless awaits, late `isPending`](docs/learning/gotcha-react-query-mutations-and-unmounts.md) — per-call callbacks die with the component; `mutateAsync` never settles offline; a hidden page resumes nothing.
- [Base UI dialogs over dialogs](docs/learning/gotcha-base-ui-nested-dialogs.md) — no veil without `forceRender`, no close on an outside press, a closing popup still holds the focus.
- [A recording cannot be moved within unless the server answers byte ranges](docs/learning/gotcha-recordings-need-byte-ranges.md) — 206 from the API and the service worker; the Cache API refuses it.
- [What the React Compiler freezes, and the components it skips](docs/learning/gotcha-react-compiler-frozen-reads.md) — `getHTML()`, registries and `new Date()` in render; new callbacks on every render elsewhere.
- [The API dev server restarts before a new migration exists](docs/learning/gotcha-dev-server-restarts-before-migration.md) — `touch` a server file after `db:generate`, or every read fails on the missing column.
- [Drizzle: insert … select needs every column, and `$onUpdate` fires on every update](docs/learning/gotcha-drizzle-insert-select-columns.md) — set the column to itself to leave it alone.
- [E2E: states that last a second, first visits to a route, and focus](docs/learning/gotcha-e2e-short-states-and-first-visits.md) — record them in the page or hold the server's answer.
- [happy-dom: what the web component tests must stub](docs/learning/gotcha-happy-dom-gaps.md) — `Image`, `execCommand`, `caches`, `:focus-visible`.
- [Tailwind 4 moves things with `translate`, not `transform`](docs/learning/gotcha-tailwind-translate-is-its-own-property.md) — transition that property; variants win by stylesheet order.
- [A "#84" in a commit message becomes "closes #84" in the release notes](docs/learning/gotcha-commit-body-hash-numbers.md) — write "decision 84"; `#` is for issues that exist.
- [Read Keep's views from dumpsys](docs/learning/gotcha-android-view-state-from-dumpsys.md) — bounds and pressed/selected flags of every view, also of a release build; check conditions in the bytecode.
- [Testing Android reminders](docs/learning/gotcha-android-lab-alarms-clock-permission.md) — `am force-stop` cancels alarms; jobs obey the clock; the permission is asked twice at most, then refused silently.
- [Views and Compose in one Android window](docs/learning/gotcha-android-views-in-compose.md) — order of disposal, focus that wanders, fields that scroll by themselves, state that the old and the new composition share after a turn.
- [Material Components themes differ from Keep's](docs/learning/gotcha-android-material-theme-traps.md) — action bar overlay, button paddings, old alert overlay, contrast setting in the palette.
- [Shared, dropped and pasted content is readable only for a while](docs/learning/gotcha-android-shared-content-lifetime.md) — copy the bytes before the activity ends; ask for the drop permission before the type.
- [What looks right on Android 15 breaks on Android 8 to 12](docs/learning/gotcha-android-versions-before-12.md) — color selectors as backgrounds, plain window colors, shadow colors, bar colors, white buttons over sheets.
- [Decompiled Keep contains code it no longer runs](docs/learning/gotcha-android-dead-code-in-keep.md) — measure the behavior before porting what the code says.
- [What a widget's views cannot do](docs/learning/gotcha-android-widgets.md) — few classes, rows used again without being cleared, the theme of the list around, less below Android 12.
- [A gray veil over the board is Android's focus highlight](docs/learning/gotcha-android-focus-highlight.md) — after real key events, in Keep as well; replay there before calling it a defect.
- [Where a pixel goes in an Android layout](docs/learning/gotcha-android-pixel-traps.md) — translucent tints, vectors at fractions, includes without margins, weights, tinted cards.
- [Android from right to left](docs/learning/gotcha-android-right-to-left.md) — `debug.force_rtl` needs a restart of the framework; recycled views forget their direction, popups take START as left.
- [Android on large screens](docs/learning/gotcha-android-large-screens.md) — a tablet by `wm size`, which qualifiers win, 580 dp popups, a split screen makes the first window anew.

## Architecture decisions

- [Client-side limits on every database pool](docs/learning/decision-database-client-limits.md) — connect, read and keepalive limits via `poolConfig()`; no `statement_timeout`, for poolers.
- [Attachments sit behind a `Storage` interface; S3 is a driver](docs/learning/decision-storage-interface-s3.md) — private bucket read only by the API, local scratch zips, atomic writes, verified migration.
- [Native US English is the repository standard](docs/learning/decision-us-english-standard.md) — the guides were adapted; Portuguese only in translations and fixtures.
- [A note card is a stretched open control with sibling controls](docs/learning/decision-card-open-control-siblings.md) — no control inside another; content lets the pointer through, controls take it back.
- [The address bar is Keep's; the router keeps its path routes](docs/learning/decision-keep-address-bar.md) — a history layer maps `/#NOTE/<id>`, `#archive`, `#search/text%253D…` to the router's routes; the view under a note rides in `history.state`.
- [An admin address counts only once it is proven](docs/learning/decision-admin-needs-proven-address.md) — `ADMIN_EMAILS` + (`email_verified` or created before the upgrade cutoff); `admin:verify-email` for password accounts.
- [The Android screens are made of the classes Keep's are made of](docs/learning/decision-android-built-from-keeps-views.md) — Views, Material Components and Glide; Compose holds state and draws what Keep lacks.
- [Android reminders ring by the rules of Google Calendar](docs/learning/decision-android-reminders-like-calendar.md) — one exact alarm for all accounts, told again daily for 14 days.
- [A note changed on two devices is joined by Keep's rules, without a question](docs/learning/decision-android-changes-on-both-sides.md) — an edit brings a note back from the trash, deleting for good wins; cross all pairs after changing `Sync.kt`.
- [The Android backgrounds are scenes of our own, drawn to be written on](docs/learning/decision-android-background-scenes.md) — one vector with named colors; measure the contrast of text over them, by night most of all.
- [A note opened from outside has no board under it](docs/learning/decision-android-note-alone.md) — Back ends the window; the launch screen waits for the note.
- [Tablets have Keep's two panes, made by a view of our own](docs/learning/decision-android-tablets.md) — resources decide, a note is open in one window only; run the device tests at both sizes.

- [Keep web merges offline text edits; the Help Center's conflict dialog does not exist there](docs/learning/decision-merge-offline-edits-like-keep.md) — measured before building; DECISIONS #75 supersedes #63's rule.

## Approaches that did NOT work

- [Reversed: card checkboxes as a pointer-only shortcut](docs/learning/decision-card-checkboxes-pointer-only.md) — hid the boxes from assistive tech; replaced by Keep's model on 2026-12-19.

## Performance notes

- [The browser suite runs on CI at about three seconds a test](docs/learning/perf-ci-browser-suite.md) — one job holds some 500 in its half hour, so it is split in three; add a shard before a shard takes 20 minutes.

## External references
