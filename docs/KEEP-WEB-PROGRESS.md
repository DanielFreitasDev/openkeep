# Keep web parity — progress log

Working log of the December 2026 re-baseline against keep.google.com. The
verdicts live in the matrix ([docs/parity/MATRIX.md](parity/MATRIX.md)); this
file records how the comparison is run, what each batch changed, and where to
pick up. Private evidence (screenshots, captures, session logs) is kept out of
the repository.

## Method

- **Reference.** keep.google.com, signed in to a dedicated test account that
  was empty when the work began, so every note in it is synthetic. Its UI
  language is the account's (pt-BR); the `hl` URL parameter is ignored.
- **Same renderer for both apps.** One Chrome (159) instance drives both
  keep.google.com and the local OpenKeep, at device pixel ratio 1, 100% zoom,
  pt-BR, America/Fortaleza. It runs in a headless virtual Wayland output
  (`kwin_wayland --virtual`) so frames keep coming while the screen is locked
  or covered — a covered or minimized window stops rendering and screenshots
  time out.
- **Observation.** REA (CDP inspection of DOM, resources, scripts) plus
  Playwright over CDP for interaction, computed styles, box models and
  `CSS.getPlatformFontsForNode` (DevTools "Rendered Fonts"). Keep's public
  stylesheet is read for exact values (scrollbars, transitions, dark theme).
- **Comparison.** Same data in both apps, a native 1440×900 viewport, the
  pointer parked on empty canvas, both pages scrolled to the top and reloaded
  before capture. Region-by-region pixel diffs report the share of differing
  pixels and of pixels differing by more than 40/255 per channel.
- **Keep quirk to remember.** Once the window has been narrow (≈600px or
  less) Keep switches its grid to an 8px gutter and keeps it after widening
  until the page reloads. Reload Keep after any narrow-width probe.

## Status vocabulary

Matrix cells use English terms: *observed*, *documented*, *inferred*,
*unverified* for evidence, and *pending*, *partial*, *validated*,
*divergent*, *blocked* for results.

## Batch 1 — typography, chrome, composer, cards (2026-12-18)

Measured at 1440×900, first mandatory scenario (pinned "Feira de sábado", a
three-item list with one item done, a long note).

- **Fonts.** Keep's chrome font, "Google Sans", is byte-for-byte the OFL
  Google Sans variable file (`wght` axis, display design) now self-hosted from
  `@fontsource-variable/google-sans`; it renders pixel-identically. Note text
  uses "Google Sans Text", a proprietary static cut; its open successor (the
  same family at `opsz` 17) sets identical advance widths, so lines break in
  the same places, and differs on 0.35% of glyph pixels (declared exclusion).
- **Icons.** Keep draws the classic Material Icons (outlined, Apache 2.0),
  lighter than the Material Symbols weight-700 set OpenKeep used; the shell,
  composer and card icons now use Keep's glyphs.
- **Header, sidebar, composer, cards, grid.** Rebuilt to Keep's box model
  (see the matrix rows SHELL, NAV, COMP, CARD, GRID). Column fit follows
  Keep's measured rule, floor((w − 16) / 256) over the full content width.
- **Scrollbar.** Keep's classic Google scrollbar (12px page bar, `#f5f5f5`
  track) — pixel-identical at rest and on hover.
- **Menus.** The gear menu now carries Keep's six items; OpenKeep-only
  entries (import/export, API tokens, webhooks, administration) moved to the
  account menu, which is OpenKeep's own surface anyway.
- **OpenKeep extras.** A per-account switch (`settings.openkeepExtras`, off by
  default, account menu) brings back the features Keep does not have; the sort
  menu, template entry points and the extra card-menu items already follow it.

Result at 1440×900 (scenario board): whole screen 0.30% of pixels differ;
cards 0.16% (0.03% above 40/255, all glyph-level), composer 0.14%, search
field and header actions 0.00%, scrollbar 0.00%. The rest is brand: logo,
wordmark, avatar, and Keep's Google-apps launcher.

## Batch 2 — editor and the first scenario's flow (2026-12-18)

- **Editor.** Keep's dialog measured frame by frame: it grows from the card
  rect in 218ms on cubic-bezier(.25,.8,.25,1) while a `#202124` scrim fades to
  60%, sits at 27.5% of the free height, hides the page scrollbar (paying it
  back as a body margin so the board does not move) and hides the opened card.
  Title, body, edited stamp, toolbar order and "Fechar" now match; opening
  puts the caret at the start of the body, or in the first open list item.
- **Scenario flow.** Open "Feira de sábado", turn "maçã" into "maça", close,
  reload: text persists, the card keeps its place, focus returns to the card
  on close and to the composer after reload — in both apps.
- **Conversion.** Hiding checkboxes on a list with ticked items now asks
  first, as Keep does, and converts to plain lines (ticked items last);
  OpenKeep's bullet conversion moved behind the extras switch.
- **Bug found and fixed.** Focusing the first list item on open exposed a
  hidden-editor write: TipTap behind a checklist saved `<p></p>` over the
  body. Lists no longer let the hidden body write
  (`docs/learning/bug-hidden-editor-wrote-list-body.md`).
- **Keep quirks noted.** Converting and trashing a note in Keep shows "Nota
  movida para a lixeira" with Desfazer; the dark-theme card and the
  reminders-moved-to-Tasks banner are one-time promotions.

Result at 1440×900 with the editor open: whole screen 1.76% (0.18% above
40/255), dialog 2.34%, board under the scrim 0.66% (0.03%); the pin 0.00%.

Verification of the batch: `pnpm check` passed; unit and integration tests
136 + 71 + 252 + 420 = 879 passed; e2e 135/135 passed (6.3 min). The first
e2e run caught three regressions, fixed before committing: a collaborator's
edit did not reach a focused (untouched) body, the editor stopped re-placing
itself when an image arrived (Base UI mounts the popup after the component's
effects, so the size watcher now starts from the ref callback), and the
absolute pin covered the recording bar's Stop button (it now hangs in the
title row). Specs for OpenKeep-only controls (file attachments, recording,
word counts, public links) turn the extras switch on first.

## Batch 3 — CI gate, palette and tooltips (2026-12-18)

- **CI audit gate.** `main` was red on `pnpm audit --prod --audit-level high`
  (46 high, 3 critical) before this work began. Upgrades within each line
  cleared all but three better-auth advisories, which need plugins OpenKeep
  does not enable and are fixed only in 1.7, where the MCP plugin moved to a
  new OAuth provider. They are recorded as reviewed (DECISIONS.md #40), and a
  test fails if any of those plugins' endpoints appears.
- **Palette.** Rebuilt from Keep's own stylesheet rules and a 1440×900
  capture: same box (244,675 452×105), swatch rings, purple selection badge,
  default glyphs, names and row labels, placement (button.x − 110, 5px over
  the button, shifted not flipped) and 218ms fade. The background previews
  stay OpenKeep's own art on a theme tint (declared).
- **Tooltips.** `rgba(60,64,67,.9)` bubble with no shadow, Roboto 12/16 at
  0.3px, gap 0, whole-pixel placement: 0.56% of pixels above 40/255.
- **Measured for the next batch.** Reminder menu (square, "Lembrar depois",
  weekday times, clock glyph) and the collaborator dialog. Keep's dialog shows
  the owner's name and address: that row is masked in every capture.

## Batch 4 — composer, checklists, settings, labels and the extras switch (2026-12-18)

- **Composer.** Text and list modes rebuilt to Keep's measurements; the open
  box's shadow turned out to be two stacked boxes (card shadow + a deeper
  drop), and the body hint needs its own layer to get Keep's greyscale
  antialiasing. Title, body and toolbar now match within 0.05%.
- **Checklists.** Editor and composer rows follow Keep's row box for box;
  the composer's rows match pixel for pixel. Keep's list editor shows a
  one-time "Para recuar…" tip (ONB-02, pending a per-account flag).
- **Settings and Edit labels.** Both rebuilt to Keep's 300px cards with
  Keep's wording; Settings now applies on Save only.
- **Extras.** Markdown typing/paste, `[[` links, the widened formatting bar,
  Ctrl+F, permission levels, public links, bulk sharing/merge, OpenKeep's
  settings sections and the label tree now wait behind the switch (matrix
  EXT-01..08), each with an e2e test for Keep's default.
- **Test data.** A label "okp-teste" now exists in both accounts (Keep's
  delete is permanent, so it stays). Capture tools mask the account identity;
  29 earlier evidence files were scrubbed.

## Batch 5 — selection, cards, snackbar, reminders, header, dark theme (2026-12-18)

- **Selection bar, selected card, snackbar, header shadow** rebuilt from
  measurements; all four match Keep pixel for pixel or within mark AA. The
  header now steps aside while notes are selected — leaving it painted under
  the bar had also forced the bar's text off subpixel antialiasing.
- **Reminders.** Keep's square menu and its pick view (calendar, time slots,
  repeat) replace OpenKeep's popover; the Google Tasks line reads "kept in
  OpenKeep" instead.
- **Extras.** The roving grid stop with arrows and saved searches moved
  behind the switch; by default every card is a tab stop, as in Keep.
- **Dark theme.** Measured board, editor, menus, dialogs, snackbar and
  selection bar; tokens corrected (menus `#202124`, dialogs `#313235`,
  hairline `#5f6368`, scrim 75%, snackbar action `#8ab4f8`).
- **Bug found and fixed (shipped in v1.46.0).** After closing a note the
  board could no longer scroll: the editor's dialog had lost
  `modal="trap-focus"`, so Base UI's scroll lock saved the editor's own lock
  and restored it. Fixed with a regression test that fails on the released
  code. Learning note: `bug-scroll-lock-base-ui-restore.md`.
- **CI.** Second push: CI green; the release job hit a 300s network timeout
  on the runner and passed on rerun (v1.47.0); deploy succeeded.

## Batch 6 — narrow windows (2026-12-19)

- **Keep web's own narrow layout is the default.** Keep never switches to
  an app layout: below 600px the header tightens to 56px, the drawer stays on
  an 80px rail that the menu opens over the page, one column runs the page's
  width and the editor opens edge to edge; below a 796px header the search
  field folds into an icon. The Android-style layout (DECISIONS #23) moved
  behind OpenKeep extras (DECISIONS #41), with the last choice remembered so a
  reload does not flash the other layout.
- **Measuring.** Two traps skewed the first numbers: a reload restores the
  previous scroll offset (the composer looked 16–24px higher), and with a
  desktop scrollbar Keep sizes from the window, scrollbar included. The tools
  now scroll to the top and hide scrollbars
  (`docs/learning/gotcha-measuring-keep-layout.md`).
- **Found along the way.** The rail's rows had no accessible name, and the
  pt-BR archive buttons read "Arquivo" (the page) instead of "Arquivar"; both
  fixed with tests.
- **CI.** Third push: CI, release v1.48.0 and deploy green; the scroll fix
  from batch 5 is live.

## Batch 7 — drawer rail, Collaborators dialog, English wording (2026-12-19)

- **Drawer rail.** Keep folds the drawer to an 80px rail (OpenKeep's was 72,
  leaving the board 4px left of Keep's) and slides it out only after 350ms
  on the rail, with a tooltip on each disc. The folded board now matches
  pixel for pixel.
- **Collaborators dialog (SHARE-01).** Rebuilt as Keep's: it takes the
  editor's place, lists people with Keep's avatars and stages everything
  until Save; Cancel returns to the note. The extras dialog (roles, public
  link) is unchanged.
- **English pass.** The account was switched to English and back in its
  Google Account settings; Keep ignores `?hl=` and `Accept-Language`. 50
  English twins already matched; ten groups of strings were fixed (colours
  above all: Coral … Chalk).
- **Incident.** One English probe left Keep's "Lista do mercado" archived and
  an empty copy on the board; the original was unarchived and the copy moved
  to the Trash, and the probes now click only inside the card they located.
- **CI.** Fourth push: CI, release v1.49.0 and deploy green.

## Batch 8 — menus, pages and empty states (2026-12-19)

- **Verified without changes.** The 1280 and 1920 boards (0.01%, header
  controls 0.00%), the list view, the hovered card, the card's More menu
  (Keep's Docs item aside) and the hovered drawer row.
- **Fixed.** The gear menu flipped to the gear's right edge (Base UI's 5px
  margin); it now opens from the left edge as Keep's does. An empty composer
  closed with "Empty note discarded"; Keep closes it silently. Empty pages
  used Roboto 20px and a centered, darker glyph; Keep's are Google Sans 22px
  with a 10% glyph 200px under the header or composer.
- **New.** The Reminders page has Keep's composer, whose note starts with a
  reminder (the current hour + 3h, or tomorrow at 08:00 past 20:00, read at
  eight times of day); a reminder alone keeps the note, and Archive appears
  once there is one. A label's page composes notes with the label and keeps
  its archived notes under "Archived".
- **Incident.** Probing that composer on Keep created ten reminder-only
  notes (a reminder counts as content). They are in Keep's Trash; their ten
  Google Tasks reminders were not deleted, because that would be permanent,
  and are left for the maintainer to remove. Evidence `NOTES.md`.
- **CI.** Fifth push: CI, release v1.50.0 and deploy green.

## Batch 9 — keyboard shortcuts (2026-12-19)

- **Keep's list, implemented.** Keep's dialog lists 27 rows; OpenKeep was
  missing `Ctrl+O/P` and `Ctrl+Shift+O/P` (list items while typing),
  `Ctrl+Shift+9`, `Ctrl+\`, `Alt+F10` / `Ctrl+Alt+T` and `@`. They work now;
  OpenKeep's n/p item selection moved to the extras.
- **The dialog** is Keep's: 685×600, ruled rows, keys as Keep prints them.
  It was read in both languages (the account switched to English and back).
  Rows and rules land on the same pixels.
- **Wording.** The label page's archived section reads "Archive" in English.
- **CI.** Sixth push: CI, release v1.51.0 and deploy green.
- **Formatting bar.** Keep floats it over the note just above the toolbar,
  where OpenKeep inserted a row that pushed the note down. Rebuilt; box and
  shadow match pixel for pixel.
- **Process slip, caught.** Web files were edited while the gate's e2e was
  running; that gate was stopped and rerun clean before any push. The stale
  CSS it caused is recorded in `gotcha-vite-stale-tailwind-css.md`.

## Batch 10 — formatting bar and version history (2026-12-19)

- **Version history** is Keep's dialog: the current note first ("Versão
  atual"), absolute stamps, authors and a Download on each, "Dispensar".
  Every text box lands on Keep's pixel. Restore became an extra. The probe
  masks authors (the account's name); one raw capture that showed it was
  deleted at once, and older outline dumps were scrubbed of the same name.
- **CI.** Seventh push: CI, release and deploy followed below.

## Batch 11 — menus, composer menu, version history rendering (2026-12-19)

- **The editor's "More" is the card's**, as on Keep: Keep's items, order and
  surface. Five OpenKeep-only items (template, find, protect, .md, print)
  had shown to everyone; they need the extras switch now. Rows 0.00%.
- **The composer's "More"** holds Keep's four items: label, drawing,
  checkboxes, and a greyed-out history. The drawing keeps the draft as a
  note; the checkboxes convert the draft both ways. Rows 0.00% in both
  themes.
- **Menus are not modal**, as Keep's are (card and gear checked): the page
  scrolls under an open menu and a click elsewhere goes through. The modal
  backdrop had also pushed menu text onto composited layers, greyscale where
  Keep's is subpixel. The card menu's rows went from 13% of pixels differing
  to 0.00%; its corners are Keep's 4px again.
- **Version history, drawn as Keep's**:
  - the dialog takes its subtitle's width (narrower in English) and lands
    on a half pixel;
  - the rows use Keep's 25px stamp line, clipboard icon and 11/13px rhythm;
  - a raised footer replaces the rule;
  - the dark surface is #202124;
  - the English wording is read off Keep.
  Title and subtitle are 0.00% in both themes. The list text stays
  greyscale where Keep's is subpixel (residual; see the learning note on
  Chrome's subpixel text).
- **Test.** The floating-bar test compared two reads of the same frame and
  passed mid-morph; it now waits for the box to hold still for 250ms.
- **CI.** Eighth push (version history, rate-limit note): CI
  50450315817, release v1.53.0, deploy 50451089415, all green.

## Batch 12 — search screen, dark dialogs, half pixels (2026-12-19)

- **Search screen** rebuilt to Keep's. A focused, empty search shows square
  640px filter cards offering only what the notes carry. To see the Labels
  and Colors cards, one synthetic note took the test label and a colour,
  then both were put back. Keep's "Things" card relies on Google's
  classifiers and stays on the roadmap; the operator help and the Files type
  are extras.
- **Results**:
  - they start 16px under the header;
  - matches are marked in Keep's #fdd663 in both themes;
  - "nothing found" is one centred line;
  - the drawer keeps the page you searched from lit;
  - the view toggle waits for results;
  - label rows in the drawer wear Keep's icon.
  Tipos card, result card, highlight, no-results and drawer all land at
  0.00% above 40 levels.
- **Dark theme** checked for the shortcuts dialog, the formatting bar and the
  empty archive:
  - the bar's dark surface is #202124 and its "on" disc Keep's;
  - the normal-text button is "Normal" in Portuguese;
  - the shortcuts dialog sizes to its table and lands on a half pixel, as
    Keep's does (shared with the history dialog).
- **CI.** Ninth push: CI 50455844010, release v1.54.0, deploy 50456680288,
  all green.
- **Follow-ups.**
  - English labels read off Keep: the formatting bar says "Normal"; the
    composer's menu and "No matching results." already matched.
  - Below 600px the search cards run from the rail to the edge.
  - Giving the accessibility test a list exposed an old axe violation: the
    checkboxes inside a list card were nested in the card's button. They
    are now a pointer shortcut hidden from assistive tech (CARD-07,
    deviation); the keyboard ticks items in the open note.

## Batch 13 — Keep's one-time tips (2026-12-19)

- **Settings** remember the tips an account dismissed (`dismissedTips`,
  migration 0024, additive; unknown ids refused). The end-to-end helper
  signs accounts up with the tips dismissed; the tips' own tests keep them.
- **Dark-theme card** (PROMO-01) at the head of the board until "Got it"
  or "Turn on"; turning dark on anywhere retires it. Title, words, buttons
  and corner land on Keep's pixels, at Keep's offsets at 1280 and 480. The
  picture is OpenKeep's own (Keep's is Google's artwork). It spans two of
  today's 16px-gutter columns; the only capture of it dates from a layout
  with 8px gutters.
- **Indent tip** (ONB-02): the blue band in list notes, until "Got it".
  Its geometry matches Keep's exactly, and so does the colour.
- **English** wording for both tips is translated: the test account had
  already seen them, so Keep cannot show them in English any more, and no
  public source quotes them.
- **Accessibility**: axe passes over both tips.
- **Search swatches** lost a hover border OpenKeep had guessed (Keep's
  tiles do not react to the pointer).
- **CI.** Tenth push (search screen and follow-ups): CI 50461055046,
  release v1.55.0, deploy 50461830575, all green.

## Batch 14 — the header's sync sequence (2026-12-19)

- **Refresh** runs Keep's measured sequence: the arrow fades out (218ms,
  linear) as Keep's 18px ring spinner turns in; the sync lands and a cloud
  with a tick fades in at 54%, then the arrow fades back about 1.3s later.
  The ring is Material's paper spinner in CSS, mounted on the click; the
  cloud is Keep's glyph. Frames from the cloud on match Keep's at 0.00%;
  the ring's turn runs about 250ms ahead of Keep's.
- **CI.** Eleventh push (one-time tips, migration 0024 applied at boot):
  CI 50463288706, release v1.56.0, deploy 50464182216, all green. Twelfth
  push (this batch): CI 50464989113, release v1.56.1, deploy 50465847719,
  all green.

## Batch 15 — the rest of Keep's web (2026-12-20 to 23)

Measured on the account area by area, and read off Keep's own script and
stylesheets where a state cannot be reached by hand (those files are Google's
and stay out of the repository). The numbers are in the matrix, the reasons in
DECISIONS #77 to #90.

- **Words.** Every text of Keep's that has a place here was compared with its
  script in English, Portuguese and Spanish: 604 entries in
  [keep-strings](parity/keep-strings/README.md), which a test holds to.
- **Cards, lists and the editor** write, indent, undo, convert and warn about
  limits as Keep does, and list items take formatting.
- **Whole notes.** Pinning, archiving, deleting and the like happen in one
  place with one history, so Undo and Ctrl+Z work on the board as well.
- **Search, labels, sharing, reminders, pictures, drawings, recordings and
  version history** follow Keep's flows, keys, limits and messages.
- **Narrow windows and the keyboard.** Below 440px the notes keep their least
  width and the page stays where it is; the focus goes where Keep's goes, and
  looks as it does there.
- **Offline.** Keep on the web only reads, and by default so does OpenKeep;
  editing offline is an extra, with an outbox for all that is done to a note.
- **Final comparison** of 25 screens from a production build, at 1440px in
  three combinations of language and theme and at 390px in one: every
  difference left is declared, comes from the data, or is a slip of Keep's.

## Next

No row of the matrix is pending or partial. What stays different is declared
there: brand, what only Google's services can do, accessibility where Keep
shuts somebody out, and slips of Keep's that are not copied. Not planned:

1. **Things** (SRCH-08): Google classifies notes with a private model, and
   OpenKeep's rules agree with it exactly on 12 of the 18 notes compared.
2. **Google Groups and contacts** in the share dialog (SHARE-03), and
   **reminders that belong to no note** (REM-03).
