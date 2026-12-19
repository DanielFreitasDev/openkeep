# Keep web parity matrix (December 2026 re-baseline)

One row per testable behavior, compared against keep.google.com as it renders
for a signed-in pt-BR account in Chrome 159 at device pixel ratio 1. Method
and batch history: [KEEP-WEB-PROGRESS.md](../KEEP-WEB-PROGRESS.md). The
feature checklist kept since v1 stays in [PARITY.md](../PARITY.md).

**Evidence:** *observed* (measured on keep.google.com), *documented* (Keep
Help Center), *inferred*, *unverified*. **Visual / Functional:** *pending*,
*partial*, *validated*, *divergent*, *blocked*. **Priority:** P1 (every
screen), P2 (a whole feature), P3 (a detail). A cell marked *brand* or
*integration* is a declared, inevitable difference: OpenKeep's own name and
logo, or a Google service OpenKeep does not have.

Pixel figures are the share of differing pixels in the region (and, in
brackets, of pixels off by more than 40/255), same data in both apps.

## Shell

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SHELL-01 | Header | 1440×900 | Load | 64px bar, inset 1px `#dadce0` bottom line, 8px inset row: menu (12,8), logo 44×40 at (64,12), wordmark at x=108 | Same geometry | observed | Wordmark is "OpenKeep" in Google Sans (Keep: "Keep" in Product Sans) — brand | P1 | `shell/TopBar.tsx` | pixel diff | validated (brand excluded) | validated |
| SHELL-02 | Header search | 1440×900 | Load | 722×48 field at x=250, `#f0f4f9`, radius 8, 56px search button, Google Sans 16px input, `#444746` placeholder | Same | observed | none (0.00%) | P1 | `shell/TopBar.tsx` | pixel diff | validated | validated |
| SHELL-03 | Header actions | 1440×900 | Load | Refresh, view, settings: 48px, black glyph at 54%, contiguous at x=1189/1237/1285 (no page scrollbar) | Same | observed | none (0.00%) | P1 | `shell/TopBar.tsx`, `IconButton.tsx` | pixel diff | validated | validated |
| SHELL-04 | Header actions | Pointer over an action | Hover | Grey disc `rgba(95,99,104,.157)`, glyph at 87%, Roboto 12px tooltip below | Same; tooltip per TIP-01 | observed | none | P2 | `IconButton.tsx`, `Tooltip.tsx` | e2e (tooltip) | validated | validated |
| SHELL-05 | Header | — | Load | Google-apps launcher (9 dots) at x=1338 | Empty 42px slot keeps the account in place | observed | integration | P3 | `shell/TopBar.tsx` | — | validated (integration) | validated (integration) |
| SHELL-06 | Header | — | Click avatar | Google account card | OpenKeep account menu: name, email, OpenKeep extras, import/export, tokens, webhooks, admin, sign out | observed | integration | P2 | `shell/AccountMenu.tsx` | e2e | validated (integration) | validated (integration) |
| SHELL-07 | Gear menu | — | Click gear | Menu from the gear's left edge (1273,56 at 1440): Settings, Enable dark theme, Send feedback, Help, App downloads, Keyboard shortcuts; 32px rows, Google Sans 14px `#3c4043`, hover 8% black | Same box; Help/App downloads open OpenKeep docs | observed | Content identical (only the page scrollbar differs); was flipped 102px left | P1 | `shell/SettingsMenu.tsx`, `menu-styles.ts` | `drawer.spec.ts` | validated | validated |
| SHELL-08 | Header refresh | — | Click refresh | The arrow fades out (218ms, linear) as an 18px, 2px #5f6368 ring spinner turns in (Material paper spinner); the sync lands and a cloud with a tick fades in at 54%; ~1.3s later the arrow fades back | Same; the spinner is held at least 0.9s (Keep's sync time when measured) | observed | cloud and rest frames 0.00%; the ring's turn runs ~250ms ahead of Keep's (residual) | P3 | `shell/TopBar.tsx`, `KeepSpinner.tsx` | `sync.spec.ts` | validated (spinner phase residual) | validated |
| SHELL-09 | Header | Page scrolled | Scroll | Hairline replaced by Material's raised shadow | Same (see batch 5 row below) | observed | pixel-identical shadow | P2 | `shell/TopBar.tsx` | — | validated | validated |
| SHELL-10 | Page | Content taller than viewport | Load | Classic 12px Google scrollbar, `#f5f5f5` track, 20% thumb | Same | observed | none (0.00%, also on hover) | P1 | `styles/app.css` | pixel diff | validated | validated |

## Navigation drawer

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| NAV-01 | Drawer | Expanded | Load | 280px rows of 48px from y=72, 25px pill end, glyph at x=25, label at x=81 Google Sans 14/20 500 ls .25px | Same | observed | none (0.54% → 0.00% with footer fix) | P1 | `shell/Sidebar.tsx` | pixel diff | validated | validated |
| NAV-02 | Drawer | Expanded | Hover a row | `#f1f3f4` row | Same token | observed | Hovered row 0.00% | P2 | `shell/Sidebar.tsx` | — | validated | validated |
| NAV-03 | Drawer | — | Current page | `#feefc3` row, glyph `#202124` (others `#5f6368`) | Same | observed | — | P1 | `shell/Sidebar.tsx` | pixel diff | validated | validated |
| NAV-04 | Drawer | — | Click menu | Collapses to an 80px rail of 48px discs at x=12; the page starts after 80px | Same (was 72px, board 4px left) | observed | Rail, composer and board identical at 1440 (0.55%, 0.00%, 0.00%) | P1 | `shell/Sidebar.tsx`, `styles/app.css` | `drawer.spec.ts`, `a11y.spec.ts` | validated | validated |
| NAV-05 | Drawer | Collapsed | Rest on the rail | After 350ms slides out over the page to 280px with a 16px drop shadow; leaving folds it at once; each disc names itself in a tooltip on the rail | Same | observed | Drawer 0.08%, tooltip 0.88% (antialiasing) | P2 | `shell/Sidebar.tsx`, `Tooltip.tsx` | `drawer.spec.ts` | validated | validated |
| NAV-06 | Drawer | Expanded | Load | "Licenças de código aberto" Roboto 12px `#5f6368`, 12px above the bottom | Same, links to OpenKeep's license | observed | target — brand | P3 | `shell/Sidebar.tsx` | pixel diff | validated | validated |
| NAV-07 | Drawer | Labels exist | Load | Labels between Reminders and Edit labels, label glyph, A to Z | Same by default; manual order, colours and emoji are extras (EXT-07) | observed | none by default | P1 | `shell/Sidebar.tsx` | `labels-search.spec.ts` | validated | validated |

## Typography

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FONT-01 | All chrome | — | Load | "Google Sans" v14 variable (`wght`, display design) | The same file, self-hosted | observed | none (byte-identical; 0.00% px) | P1 | `styles/fonts.css`, `vite.config.ts` | pixel diff | validated | validated |
| FONT-02 | Note text | — | Load | "Google Sans Text" v12 static (proprietary) | OFL Google Sans at `opsz` 17 | observed | Identical advance widths and line breaks; 0.35% (400) / 0.83% (500) glyph pixels — declared exclusion (license) | P1 | `styles/fonts.css`, `styles/app.css` | width + pixel probe | validated (declared exclusion) | validated |
| FONT-03 | Wordmark | — | Load | Product Sans (proprietary) | Google Sans 22px | observed | brand | P3 | `shell/TopBar.tsx` | — | validated (brand) | validated |
| FONT-04 | Captions, footer | — | Load | Roboto for section captions, footer link, promo body | Roboto (`@fontsource/roboto`) | observed | — | P2 | `main.tsx` | pixel diff | validated | validated |

## Composer

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| COMP-01 | Notes | — | Load | 600×46 bar, 32px below the header, centered, two-layer shadow, `#e0e0e0` border, hint Google Sans 16px at 60% black | Same | observed | 0.14% (0.00%) | P1 | `notes/Composer.tsx` | pixel diff | validated | validated |
| COMP-02 | Notes | — | Load | New list, New note with drawing, New note with image: 48px, 6px apart, 12px from the right, 54% black | Same | observed | — | P1 | `notes/Composer.tsx` | pixel diff | validated | validated |
| COMP-03 | Notes | — | Click the hint | Expands: Title, body, pin, toolbar (format, background, remind, collaborator, image, more, undo, redo, Close) | Same (see the batch 4 rows below) | observed | validated in batch 4 | P1 | `notes/Composer.tsx` | e2e | validated | validated |
| COMP-04 | Notes | Expanded, empty | Close / Esc / click away | Collapses without a word: no note, no snackbar (also after typing and erasing) | Same (the "Empty note discarded" snackbar is gone) | observed | none | P1 | `notes/Composer.tsx` | `notes-core.spec.ts` | validated | validated |
| COMP-05 | Notes | — | New list | List composer: title, first "item da lista" row focused | Same (COMP-03, batch 4) | observed | rows 0.00% | P1 | `notes/Composer.tsx` | e2e | validated | validated |

## Board and cards

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| GRID-01 | Notes | Any width | Load | N = floor((w − 16)/256) columns of 240px, 16px gutter, centered; one page-wide column below 600px | Same rule | observed (390–1920) | Board 0.00–0.01% at 480, 700, 1000, 1280, 1440, 1920 (overlay scrollbars) | P1 | `grid/masonry.ts`, `grid/NotesGrid.tsx` | `masonry.test.ts` + pixel diff | validated | validated |
| GRID-02 | Notes | Pinned + others | Load | "FIXADAS"/"OUTRAS" Roboto 11/16 500 ls .8px `#5f6368`, 16px in from the grid, 32px under the composer, 8px above cards, 72px between sections | Same | observed | — | P1 | `routes/_shell/index.tsx`, `grid/NotesGrid.tsx` | pixel diff | validated | validated |
| GRID-03 | Notes | Width ≤ ~600 | Load | Rail drawer, one full-width column from x=88, min card 344px (overflows at 390) | Same since batch 6 (NARROW-01–07); below 440px OpenKeep keeps reflowing where Keep scrolls sideways (NARROW-08) | observed | see NARROW-03 | P1 | `routes/_shell.tsx`, `grid/NotesGrid.tsx` | `narrow.spec.ts` | validated | validated |
| GRID-04 | Notes | Same column | Load | 16px between cards in a column; 8px below 600px | Same | observed | none | P1 | `grid/masonry.ts` | `masonry.test.ts` | validated | validated |
| GRID-05 | Notes | Last card | Load | Page ends 16px below the last card | Same | observed | — | P2 | `routes/_shell/index.tsx` | pixel diff | validated | validated |
| CARD-01 | Card | Text note | Load | 240px, radius 8, `#e0e0e0` border; title Google Sans 20/25 ls .2857px, 16px padding; body Google Sans Text 14.67/24, 12/16px padding | Same | observed | 0.09% (0.00%) | P1 | `notes/NoteCard.tsx`, `notes/NoteBody.tsx` | pixel diff | validated | validated |
| CARD-02 | Card | List note | Load | 31px rows, 18px box at 71%, text 30px in; hairline, "N item concluído" Google Sans 15px with a turned chevron, ticked rows at 71% | Same | observed | 0.03% (0.00%) | P1 | `notes/NoteBody.tsx` | pixel diff | validated | validated |
| CARD-03 | Card | Long note | Load | Whole text, 24px lines | Same | observed | 0.41% (0.07%), glyph-level | P1 | `notes/NoteBody.tsx` | pixel diff | validated | validated |
| CARD-04 | Card | Pointer over card | Hover | Shadow, toolbar fades in (218ms): background, remind, collaborator, image, archive, more; pin at 38%; 20px select disc | Same | observed | Card, toolbar, mark 0.00% >40 | P1 | `notes/NoteCard.tsx`, `IconButton.tsx` | — | validated | validated |
| CARD-05 | Card | — | Click More | Text: Adicionar marcador, Adicionar desenho, Fazer uma cópia, Mostrar caixas de seleção, Copiar para o Google Docs, Histórico de versões, — , Excluir nota. List adds Desmarcar todos os itens, Excluir itens marcados and Ocultar caixas de seleção | Same, without "Copy to Google Docs" (so 9px narrower, 32px shorter) | observed | integration (Docs) | P1 | `notes/NoteCard.tsx` | e2e | validated (integration) | validated (integration) |
| CARD-06 | Card | List note | Click a box | Ticks without opening the note | Same | inferred | — | P2 | `notes/NoteBody.tsx` | e2e | validated | pending |

## First mandatory scenario

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| S1-01 | Notes | Three synthetic notes | Load | Board as measured | Same | observed | 0.30% whole screen, brand + glyphs | P1 | — | pixel diff | validated | validated |
| S1-02 | Editor | — | Open the pinned note | Dialog grows from the card rect in 218ms cubic-bezier(.25,.8,.25,1), scrim `#202124` to 60% ease-in; caret at the start of the body (first open item for a list), wherever the card was clicked | Same | observed (frame by frame) | Settled dialog 2.34% (0.30%), the rest the edit time | P1 | `notes/EditorModal.tsx` | pixel diff + `s1-flow` probe | validated | validated |
| S1-03 | Editor | Open | Edit an accent ("maçã" → "maça"), close, reload | Text persists, card keeps its place, focus returns to the card on close and to the composer after reload | Same | observed | — | P1 | `notes/EditorModal.tsx` | `s1-flow` probe, e2e | validated | validated |

## Editor

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| EDIT-01 | Editor | Desktop | Open | 600px dialog centred on the window; container top = (vh − (h + 32)) × 0.275; re-centres in 130ms as it grows | Same formula (verified on three notes to 0.01px) | observed | — | P1 | `notes/EditorModal.tsx` | pixel diff | validated | validated |
| EDIT-02 | Editor | Open | — | Title Google Sans 20/24 ls .125px, hint "Título" 500 at 60% black; body 14.67/24 with 12/16/4 padding; "Editada: HH:MM" Roboto 12/16 80% black, creation time as tooltip | Same | observed | title 0.12%, body 0.17% | P1 | `notes/EditorModal.tsx`, `styles/app.css` | pixel diff | validated | validated |
| EDIT-03 | Editor | Open | — | Toolbar: format, background, remind, collaborator, image, archive, more, undo, redo (34px, 16px apart, 71%; undo/redo 25% when idle; redo = mirrored undo); "Fechar" Google Sans 14/20 500 | Same; file attach and recording only with extras | observed | 0.24% | P1 | `notes/EditorModal.tsx`, `assets/icons/redo.svg` | pixel diff | validated | validated |
| EDIT-04 | Editor | Open | — | Page scrollbar hidden, body gets a 12px right margin so the board stays put; the opened card is not drawn | Same | observed | board 0.66% (0.03%) | P1 | `notes/EditorModal.tsx`, `styles/app.css` | pixel diff | validated | validated |
| EDIT-05 | Editor | Open | Esc / Close / click outside | Saves and morphs back onto the card (218ms) | Same | observed | — | P1 | `notes/EditorModal.tsx` | e2e | validated | validated |
| EDIT-06 | Editor | List item focused | Esc | Closes the note | Closes it (stepping onto the item is an extra) | observed | — | P2 | `notes/ChecklistEditor.tsx` | e2e | validated | validated |
| EDIT-07 | Editor | — | URL | `#NOTE/<id>` while open, `#home` after | `?note=<uuid>` | observed | Route format | P3 | `routes/_shell.tsx` | — | divergent | divergent |

## List ↔ text conversion

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| CONV-01 | Card / editor | List with ticked items | Hide checkboxes | "Excluir itens marcados" dialog (430px, ✕ / Excluir / Manter), no scrim | Same | observed | text 0.09%, buttons 0.00% | P1 | `hooks/use-hide-checkboxes.tsx` | e2e | validated | validated |
| CONV-02 | Card / editor | — | Manter | Plain lines, unticked first, ticked last; no bullets | Same (bullets only with extras) | observed | — | P1 | `modules/notes/service.ts` | integration + e2e | validated | validated |
| CONV-03 | Card / editor | — | Excluir | Ticked items deleted, the rest become lines | Same | inferred | — | P2 | `hooks/use-hide-checkboxes.tsx` | e2e | validated | validated |
| CONV-04 | Card / editor | — | ✕ | Nothing changes | Same | observed | — | P2 | `hooks/use-hide-checkboxes.tsx` | e2e | validated | validated |

## Palette and tooltips

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PAL-01 | Card palette | Card hovered | Click "Opções de plano de fundo" | 452×105 white card, radius 10, Keep shadow, at button.x − 110 and 5px over the button's foot; slid back inside the window, not flipped; fades in over 218ms linear, closes at once | Same geometry (244,675 452×105 for the scenario's list card) | observed | none | P1 | `notes/PalettePopover.tsx` | e2e (color) | validated | validated |
| PAL-02 | Palette colours | Popup open | Look | 12 swatches 32px, margin 2, row padding 8/9/3; 2px ring in the swatch's colour; default: white, `#e0e0e0` ring, "reset colour" glyph `#202124` | Same; colours row 5.20% (0.04% above 40) | observed | Sub-pixel ring anti-aliasing | P1 | `notes/ColorPicker.tsx`, `app.css` | pixel diff | validated | validated |
| PAL-03 | Palette states | Popup open | Hover / focus / choose | Hover or keyboard focus: ring `rgba(0,0,0,.87)`; chosen: ring `#a142f4` + 16px purple check badge offset 6px (4px on pictures); chosen wins over hover | Same rules | observed | none | P1 | `app.css` | — | validated | validated |
| PAL-04 | Palette backgrounds | Popup open | Look | 10 × 40px under a `#dadce0` rule, centred, 5px row padding; default shows "image not supported" `#5f6368` in a `#e0e0e0` ring; thumbnails are Google's illustrations | Same geometry and default; thumbnails are OpenKeep's own art on a theme tint | observed | Artwork — declared (Google's illustrations are not reused) | P2 | `notes/ColorPicker.tsx`, `notes/NoteBackground.tsx` | pixel diff | divergent (declared) | validated |
| PAL-05 | Palette names | — | Hover a swatch | pt-BR: Padrão, Vermelho, Laranja, Amarelo, Verde, Verde-azulado, Azul, Azul-escuro, Roxo, Rosa, Marrom, Cinza; backgrounds Padrão, Mercado, Comida, Música, Receitas, Notas, Lugares, Viagem, Vídeo, Comemoração; row labels "1 de 2: cor: 12 opções…" | Same (EN mirrors: Red, Orange, …, Gray) | observed (pt-BR); EN unverified | none in pt-BR | P2 | `locales/*/notes.json` | e2e | validated (pt-BR) | validated |
| TIP-01 | Tooltip | Pointer on a toolbar button | Hover | Bubble right off the button's foot (gap 0), centred on whole pixels, `rgba(60,64,67,.9)`, no shadow, radius 4, padding 4/8, white Roboto 12/16 w400, 0.3px tracking | Same; 0.56% of pixels above 40 (glyph rendering) | observed | Glyph anti-aliasing | P1 | `Tooltip.tsx` | e2e | validated | validated |

## Composer, checklists, settings and labels

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| COMP-01 | Composer, text | Board | Click "Criar uma nota…" | 600×129, 1px `#e0e0e0` border, the card shadow under a `0 3px 5px rgba(0,0,0,.2)` drop; Google Sans 20/24 title (41px row), 34px pin 5px down 12px in; body hint on its own layer (greyscale AA) | Same | observed | Title 0.05%, body 0.00%, toolbar 0.00% (none above 40) | P1 | `notes/Composer.tsx`, `app.css` | e2e | validated | validated |
| COMP-02 | Composer toolbar | Expanded | Look | format, palette, remind, collaborator, image, more, undo, redo on a 50px pitch; no archive; "Fechar" 15px off the edge | Same; archive is an extra | observed | Format is disabled in list mode (Keep formats list items) | P1 | `notes/Composer.tsx` | e2e | validated | partial |
| COMP-03 | Composer, list | Board | Click "Nova lista" | One focused 38px row (rules at 15% black, handle, box, ×) then "+ Item da lista"; 600×175 | Same | observed | Rows 0.00%; Keep's undo is already enabled | P1 | `notes/Composer.tsx` | e2e | validated | partial |
| LIST-01 | Editor checklist | List note open | Look | 36px rows between 1px rules shown while focused (`rgba(0,0,0,.15)`); 24px handle 54%, 18px box at +24, Google Sans Text 14.67/24 at +53 (500px), 26px delete at the right edge on hover/focus; "+ Item da lista" 38px at 71%; 570px rule, Google Sans 15 "n itens concluídos", ticked rows at 71% | Same | observed | Title 0.01%, header 0.00%, ticked row 0.02%; rows 1.9% from Keep's half-pixel dialog top | P1 | `notes/ChecklistEditor.tsx` | e2e | validated | validated |
| ONB-02 | List editor tip | A list note opened, tip not dismissed | Look; "Entendi" | Blue #1a73e8 band under the toolbar, 50px, "Para recuar, arraste os itens da sua lista ou use o atalho CTRL + ]." in Roboto 13 white 15px in, "Entendi" 15px from the edge, the note's rounded bottom corners; dismissed for good | Same; remembered per account (settings.dismissedTips, migration 0024); English wording translated, not read off Keep | observed | band geometry identical; band 0.03% >40, corners 0.00% >40 | P3 | `notes/EditorModal.tsx`, `hooks/use-tip.ts` | `tips.spec.ts`, `a11y.spec.ts` | validated | validated |
| SET-01 | Settings | Gear → Configurações | Open | 300×389 card at the centre over a `rgba(10,10,10,.6)`×.75 wash; Google Sans 22 title; blue Google Sans 14 heads; Google Sans 12 rows with 18px boxes at 54% (add to bottom, move checked, rich previews, dark theme; enable sharing); Cancelar / Salvar, nothing applied before Salvar | Same; OpenKeep sections (system theme, reminder times, protection, calendar, storage, danger zone) only with extras | observed | Rows 0.88% (box glyph AA); buttons and wash 0.00% | P1 | `shell/SettingsDialog.tsx` | e2e | validated | validated |
| LAB-01 | Edit labels | Drawer → Editar marcadores | Open | Square 300px card, Google Sans 16 title, 26px rows on a 45px pitch: ×/+, "Criar novo marcador" (188px), ✓; each label: tag (bin on hover), name, pencil (✓ while renaming); A to Z; delete asks "Excluiremos esse marcador…"; "Concluído" over a `#dadce0` rule | Same; colours, emoji, nesting and manual order only with extras | observed | Title, label row, footer 0.00%; create row half-pixel AA | P1 | `labels/EditLabelsDialog.tsx`, `shell/Sidebar.tsx` | e2e | validated | validated |

## Selection, cards, snackbar, header

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SEL-01 | Selection bar | One card selected | Look | Replaces the header: 60px ×, "1 nota selecionada" Google Sans 22 `#3c4043`, 44px actions on a 54px pitch in `#1a73e8` (pin/unpin, palette, remind, archive, more); full palette hung from the button's centre; More: add label, copy, delete | Same | observed | 0.00% | P1 | `shell/SelectionBar.tsx`, `TopBar.tsx` | e2e | validated | validated |
| SEL-02 | Selected card | One card selected | Look | 2px `#202124` edge inside the card's box; pin kept at 71%; select mark 7px outside the corner, wearing the note colour, `#6f6f6f` once selected | Same | observed | 0.43% (mark edge AA) | P1 | `notes/NoteCard.tsx` | e2e | validated | validated |
| SNK-01 | Snackbar | Archive a note | Look | 30px from the bottom-left corner, `#323232` (dark `#313235`), ≥452×64, radius 3, 2px drop; Roboto 14 white; Google Sans "Desfazer" `#ffbb00` (dark `#8ab4f8`); 26px × | Same | observed | 0.04% light, 0.04% dark | P1 | `SnackbarHost.tsx` | e2e | validated | validated |
| SHELL-09 | Header | Page scrolled | Scroll | Hairline replaced by Material's raised shadow | Same | observed | pixel-identical shadow | P2 | `shell/TopBar.tsx` | — | validated | validated |
| KBD-01 | Board keyboard | Board | Tab / arrows | Every card (and its controls) is in the Tab order; arrows do not move between cards | Same by default; roving stop + arrows with extras | observed | none | P2 | `grid/NotesGrid.tsx`, `notes/NoteCard.tsx` | e2e | — | validated |

## Dark theme

| ID | Screen | Expected (Keep) | Current (OpenKeep) | Visual |
|---|---|---|---|---|
| DARK-01 | Board | `#202124` page, `#5f6368` header hairline and card borders, `#c4c7c5` menu icon | Same; 0.39% of the board differs (logo, avatar, apps slot); collapsed composer hint keeps greyscale AA where Keep uses subpixel (1.3%) | validated (brand excluded) |
| DARK-02 | Editor | `#202124` scrim at 75% | Same; dialog 4.4% (edit time), scrim 1% (footer text) | validated |
| DARK-03 | Menus and dialogs | Menus on `#202124`; dialogs and snackbar on `#313235`; snackbar action `#8ab4f8` | Same; settings 1.1%, labels 1.95%, reminder 2.8% (integration line), palette swatches identical (thumbnails are OpenKeep's art) | validated |
| DARK-04 | Selection bar | `#8ab4f8` actions | Same; 0.00% | validated |

## Narrow windows

Measured with fresh loads, the page scrolled to the top and overlay scrollbars
(`Emulation.setScrollbarsHidden`), so window and page widths agree.

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| NARROW-01 | Header below 600px | Window < 600px | Load | 56px bar, insets 4/4/4/8, menu at 8, logo gives way (ellipsis), no view toggle; search folded into its icon | Same | observed | Header 0.00% at 480 (menu, actions, hairline) | P1 | `shell/TopBar.tsx` | `narrow.spec.ts` | validated | validated |
| NARROW-02 | Drawer below 600px | Window < 600px | Load; main menu; move around; main menu | 80px rail whatever the drawer was left at (discs 8px in); the menu opens the 280px drawer over the page with a 16px drop shadow, it stays open across navigation and outside clicks, the menu closes it | Same | observed | Opened drawer 0.16%, edge 0.00% | P1 | `shell/Sidebar.tsx`, `stores/ui.ts` | `narrow.spec.ts` | validated | validated |
| NARROW-03 | Board below 600px | Window < 600px | Load | Composer and one column from 88px to 8px off the edge, 8px between cards; captions on the cards' edge, 12px under the composer, 16px over the cards, 56px between sections | Same | observed | Composer 0.00%; cards identical with antialiasing smoothed out (Keep's note text renders greyscale here, OpenKeep's subpixel) | P1 | `grid/masonry.ts`, `grid/NotesGrid.tsx`, `notes/Composer.tsx`, `routes/_shell/index.tsx` | `narrow.spec.ts`, `masonry.test.ts` | validated (AA) | validated |
| NARROW-04 | Search in a narrow header | Header < 796px | Search icon; again; type; back | The icon leads to the search page; there it opens the field over the menu and logo (raised, back arrow, clear), focused; typing searches; the back arrow folds it again and stays | Same; the field stays light in the dark theme, as Keep's | observed | 0.00% light, 0.00% >40 dark | P1 | `shell/TopBar.tsx` | `narrow.spec.ts` | validated | validated |
| NARROW-05 | Header 600–1023px | Window < 1024px | Load | 10px after the field, none before the account group; 30px and 5px from 1024px | Same | observed | Control positions identical at 480/700/1000/1440 | P2 | `shell/TopBar.tsx` | — | validated | — |
| NARROW-06 | Composer 600px+ | Narrow page | Load | 16px of page either side until it reaches 600px | Same | observed | 0.00% at 700 | P2 | `notes/Composer.tsx` | — | validated | — |
| NARROW-07 | Editor below 632px | Narrow window | Open a note | 600px or the page less 32px; below 600px edge to edge, 27.5% down the free height without the 16px frame, bar buttons 40px apart, pin 15px in | Same | observed | Box identical at 480/620/1440; bar and title 0.00% >40 | P1 | `notes/EditorModal.tsx` | — | validated | — |
| NARROW-08 | Below 440px | Window < 440px | Load | Keep fixes a 440px page and scrolls sideways | OpenKeep keeps reflowing (WCAG 1.4.10) | observed | Deliberate | P2 | — | — | deviation | deviation |

## Pages and views

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| LIST-01 | Notes | — | List view | One 600px column, cards at x=554 (1440) | Same | observed | Board 0.03%, header 0.00% | P1 | `grid/masonry.ts` | `masonry.test.ts` | validated | validated |
| PAGE-01 | Archive | Nothing archived | Load | 120px glyph (black 10%) 200px under the header; "Suas notas arquivadas são exibidas aqui", Google Sans 22px, 20px below | Same | observed | 0.00% >40 | P2 | `EmptyView.tsx` | `keep-wording.test.ts` | validated | validated |
| PAGE-02 | Reminders | — | Load; open the composer; close | Composer on the page; the note opens with a reminder (current hour + 3h, or tomorrow 08:00 past 20:00); a reminder alone keeps the note; Archive offered once there is a reminder; empty state 200px under the composer | Same | observed (8 times of day) | 0.00% >40 | P1 | `routes/_shell/reminders.tsx`, `notes/Composer.tsx`, `lib/reminder-defaults.ts` | `reminders.spec.ts`, `reminder-defaults.test.ts` | validated | validated |
| PAGE-03 | Label page | — | Load; compose | Composer; the note wears the label; Pinned, Others and Archived sections; "Não há notas com este marcador ainda" | Same | observed | 0.10% (label glyph) | P1 | `routes/_shell/label.$.tsx`, `lib/note-selectors.ts` | `labels-search.spec.ts`, `note-selectors.test.ts` | validated | validated |
| PAGE-04 | Trash | — | Load | Italic banner "As notas na lixeira são excluídas após sete dias." with "Esvaziar lixeira" | Same wording for the default week; other retentions are counted | observed | Empty-trash state not observable on Keep (it holds notes) | P2 | `routes/_shell/trash.tsx` | `keep-wording.test.ts` | validated (banner) | validated |

## Keyboard shortcuts

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| KEY-01 | Shortcuts dialog | — | `?`, `Ctrl+/` or gear → Atalhos do teclado | 685×600 centered, close cross 16px in; "Atalhos do teclado" Google Sans 18 bold; Navegação / App / Ações / Editor in Google Sans 15 bold (later ones 15px lower); 27 ruled rows, label 13.5px `#5f6368`, keys 13.5px bold `#3c4043` as Keep prints them | Same; extras add an "OpenKeep extras" section | observed (pt and en) | Box identical; rows and rules on the same pixels; 0.10% with antialiasing smoothed out | P2 | `shell/ShortcutsDialog.tsx` | `keep-keys.spec.ts`, `keyboard-multiselect.spec.ts` | validated | validated |
| KEY-02 | List editor | Typing in an item | `Ctrl+O` / `Ctrl+P`; with Shift | Next / previous item; Shift moves the item (O up, P down) | Same; n/p selection is an extra | observed | none | P2 | `notes/ChecklistEditor.tsx` | `keep-keys.spec.ts` | — | validated |
| KEY-03 | Editor | Note open | `Ctrl+Shift+9`, `Ctrl+\`, `Alt+F10` / `Ctrl+Alt+T`, `Ctrl+Alt+0/1/2` | Toggle note/list; clear formatting; focus the toolbar; text styles | Same | observed | none | P2 | `notes/EditorModal.tsx` | `keep-keys.spec.ts` | — | validated |
| KEY-04 | Board | Nothing focused | `@` | Send feedback | Opens OpenKeep's issue tracker, as the gear menu's item does | observed | target — brand | P3 | `hooks/use-app-keys.tsx` | `keep-keys.spec.ts` | — | validated |
| FMT-01 | Formatting bar | Note or composer open | Formatting options | A 339×38 raised strip (radius 2, padding 2) floating 6px above the toolbar, lined up with its button: H1, H2, Aa · B, I, U, clear; 34px discs 50px apart, glyphs at 71%, the current style on a 16% grey disc | Same; H1/H2/Aa drawn as Google Sans letters (Keep's are its own artwork); extras add the markdown buttons, wrapping upward | observed | Box and shadow 0.00%; B/I/U/clear 0.61%; letters 5% | P2 | `notes/FormatBar.tsx` | `keep-keys.spec.ts` | validated (glyph art) | validated |
| HIST-01 | Version history | Note with edits | More → Histórico de versões | As wide as its subtitle (429px in Portuguese, 382px in English), centred on a half pixel; radius 12, 26px close cross with a 24px glyph; "Baixe uma versão anterior da sua anotação em formato de texto." at 71% opacity; rows 11px over and 13px under a hairline (#f1f2f3; #36383c dark), the first 4px lower: Keep's clipboard at 87%, the stamp 5px after it on a 25px line, "Versão atual" and the author (5px in) at 71%, a blue Download level with the stamp; a raised 48px footer with "Dispensar"; dark surface #202124. In English "Version history", "Download a previous version of your note in text format.", "Current Version", "Download", "Dismiss" | Same; the current note comes first (OpenKeep's server keeps the states before each editing session); Restore is an extra | observed (author lines masked) | Title and subtitle 0.00% in both themes; "Versão atual" 0.04%; close, icon, rules and Download under 40 levels; the list text is greyscale where Keep's is subpixel (residual) | P2 | `notes/VersionHistoryDialog.tsx`, `lib/dates.ts`, `assets/icons/assignment.svg` | `notes-core.spec.ts`, `dates.test.ts`, `keep-wording.test.ts` | validated (list antialiasing residual) | validated |
| COMP-06 | Composer "More" | Expanded | Click More | 197px menu flush under the button: Adicionar marcador, Adicionar desenho, Mostrar caixas de seleção, Histórico de versões greyed out (54%, arrow cursor, no highlight); no Excluir nota | Same; the drawing keeps the draft as a note and opens on it, the checkboxes turn lines into items and back; throwing the draft away is an extra | observed | rows 0.00% light and dark | P1 | `notes/Composer.tsx`, `menu-styles.ts` | `notes-core.spec.ts` | validated | validated |
| DARK-05 | Version history, menus | Dark theme | Open | History on #202124 with a #36383c hairline and a black raised footer; menus on #202124, greyed item at 54% of #e8eaed | Same | observed | history title and subtitle 0.00%; composer and editor menu rows 0.00% | P2 | `styles/app.css` | pixel diff | validated | — |
| SRCH-01 | Search screen | Field focused, nothing typed | Look | 800px column of 640px square cards (white; #28292c dark) on the light elevation, 16px apart: "Tipos", "Marcadores", "Coisas", "Cores", each only when the notes carry it; 40px Roboto 15 medium titles; 157px tiles four to a card, 2px apart — types blue #1a73e8 (#8ab4f8 dark) with the icon at a quarter of the width and the caption from 80% down, labels grey #f5f5f5 (#3c4043); colours as 50px circles in eighths, the default among them once any note has a colour; the view toggle hidden | Same; "Coisas" not reproduced (Google classifiers, roadmap); the operators card and the Files type are extras | observed (Lists, Labels and Colors seen; other type icons inferred) | Tipos card 0.12% >40 light, 0.00% dark; Listas tile 0.00% | P1 | `routes/_shell/search.tsx`, `lib/note-selectors.ts` | `labels-search.spec.ts`, `note-selectors.test.ts` | validated (Things deferred) | validated |
| SRCH-02 | Search results | Words typed | Look | Results 16px under the header; matched words on #fdd663 with #202124 text in both themes; archived matches under the board's caption | Same | observed | result card 0.00% >40, highlighted word 0.00% (both themes) | P1 | `routes/_shell/search.tsx`, `styles/app.css` | `labels-search.spec.ts` | validated | validated |
| SRCH-03 | Search, nothing found | Words typed | Look | "Nenhum resultado encontrado." Roboto 14 #202124, centred, 40px under the header, no glyph | Same | observed | content area 0.00% | P2 | `routes/_shell/search.tsx` | `labels-search.spec.ts` | validated | validated |
| SRCH-04 | Drawer on the search screen | Search from a page | Look | The page searched from stays lit (Notes on a fresh load) | Same (data-selected, not aria-current) | observed | drawer 0.00% (label icon now Keep's) | P2 | `shell/Sidebar.tsx` | `labels-search.spec.ts` | validated | validated |
| FMT-02 | Formatting bar | Dark theme | Open | #202124 bar; "on" disc rgba(154,160,166,.16) inside an 87% button (rgba(95,99,104,.16) light); the normal-text button is "Normal" in both languages | Same | observed | discs within one level; box 1.72% >40 (own H1/H2/T glyphs) | P2 | `styles/app.css`, `notes/FormatBar.tsx` | `keep-wording.test.ts` | validated (glyphs declared) | validated |
| SC-01 | Shortcuts dialog | Open | Look | Sized to its table (684.906px in Portuguese), centred on a half pixel (x = 371.5) | Same, via a shared half-pixel snap | observed | dark 0.06% >40, light 0.14% >40 | P2 | `shell/ShortcutsDialog.tsx`, `hooks/use-half-pixel-snap.ts` | pixel diff | validated | — |
| SRCH-05 | Search screen, narrow | Window 480 / 1000 | Look | Cards 80px in from either side up to 640px; below 600px from the rail to the edge (400px at 480, tiles 97px) | Same | observed | card boxes identical at 480/1000/1440 | P2 | `routes/_shell/search.tsx` | — | validated | — |
| CARD-07 | List card boxes | Keyboard, screen reader | Tab through a list card | Keep's card is no single control; its boxes are tab stops (role checkbox, tabindex 0) | The card is one button, so its boxes are a pointer shortcut hidden from assistive tech; the keyboard ticks items in the open note (axe nested-interactive) | observed | — | P2 | `notes/NoteBody.tsx` | `a11y.spec.ts`, `checklists.spec.ts` | deviation (a11y) | deviation (a11y) |
| EDIT-08 | Editor "More" | Open note | Click More | The card's menu (CARD-05), 206px wide, flush under the button's left edge: Adicionar marcador, Adicionar desenho, Fazer uma cópia, (Desmarcar todos os itens, Excluir itens marcados,) Mostrar/Ocultar caixas de seleção, Copiar para o Google Docs, Histórico de versões, rule, Excluir nota | Same items and order without "Copy to Google Docs"; template, find, protect, .md and print only with extras (they showed by default before) | observed | rows 0.00%, rule 0.10% | P1 | `notes/EditorModal.tsx` | `notes-core.spec.ts` | validated | validated |
| MENU-01 | Menus | A menu open | Wheel; click another card | The page scrolls under the menu, which stays open; the click closes it and opens that card (card and gear menus checked) | Same: every menu is non-modal (Base UI's modal menus locked the page and swallowed the click) | observed | — | P1 | every `Menu.Root` | `notes-core.spec.ts` | validated | validated |
| MENU-02 | Card "More" | Menu open | Look | 4px corners; text drawn on the page's own layer, with subpixel antialiasing | Same (was square-cornered; the modal backdrop pushed every menu onto a composited layer, greyscale text) | observed | rows 0.00% (from 13% at up to 40 levels) | P2 | `notes/NoteCard.tsx` | pixel diff | validated | — |

## English wording

The test account was switched to English in its Google Account settings,
read, and switched back. Of the Keep strings whose Portuguese OpenKeep
already shared, 50 English twins matched; the rest are fixed and pinned in
`i18n/keep-wording.test.ts`.

| ID | Where | Keep (en / pt-BR) | Was (OpenKeep en / pt-BR) | Status |
|---|---|---|---|---|
| EN-01 | Note colours | Coral, Peach, Sand, Mint, Sage, Fog, Storm, Dusk, Blossom, Clay, Chalk / Vermelho … Cinza | Red, Orange, Yellow … / same | fixed |
| EN-02 | Palette accessible names | "Background options. Select to change note color or add background." and the two group labels | Close paraphrases | fixed |
| EN-03 | Back arrows (narrow search field, reminder picker) | Go back / Voltar | Back / Voltar | fixed |
| EN-04 | Drawer rows' accessible names | "Edit Labels"; Archive / "Arquivadas" (visible "Edit labels", "Arquivo") | Visible text only | fixed |
| EN-05 | Pinned note's select mark | Select pinned note / Selecionar nota fixada | Select note | fixed |
| EN-06 | Settings | Notes and Lists; Move checked items to bottom | Notes and lists; … to bottom of list | fixed |
| EN-07 | Creation tooltip | Created yesterday, 7:11 PM / Criação: ontem, 19:11 | Created Jul 1, 2026 / Criada em … | fixed |
| EN-08 | Search controls (pt-BR) | Pesquisa (placeholder Pesquisar) | Pesquisar | fixed |
| EN-09 | Trash action (pt-BR) | Esvaziar lixeira | Esvaziar Lixeira | fixed |
| EN-10 | Google-only | "Copy to Google Docs", "Google apps", Tasks lines | Not offered | deliberate |

## Bugs found and fixed along the way

| ID | Bug | Cause | Fix | Test |
|---|---|---|---|---|
| BUG-01 | Board could not scroll after closing a note (v1.46.0–v1.47.0) | Editor dialog lost `modal="trap-focus"`; Base UI's lock saved and restored the editor's `overflow: hidden` | `trap-focus` back, layout-effect lock that restores exactly what it set | `notes-core.spec.ts` "closing a note gives the page its scroll back" |
| BUG-02 | Main-menu icon one shade too light | Generic icon-button colour overrode `--k-icon` | Bare button | pixel diff |
| BUG-03 | Rail rows had no accessible name (links and "Edit labels" button) | The collapsed drawer dropped each row's text | Text kept as `sr-only` on the rail | `a11y.spec.ts` "the collapsed rail keeps a name on every row" |
| BUG-04 | pt-BR editor and composer archive buttons read "Arquivo" (the page) | Used the drawer's noun key | Keep's verb, "Arquivar" | `locale.spec.ts` |

## OpenKeep extras gating

| ID | Feature | Default (extras off) | With extras | Test |
|---|---|---|---|---|
| EXT-01 | Markdown as you type, markdown paste, `[[` links | Off; `#label` quick-labeling stays (Keep has it) | On | `notes-core.spec.ts` (Keep default), `markdown`, `note-links` |
| EXT-02 | Formatting bar | Keep's seven buttons | + H3, strike, lists, quote, code, link, rule, table | `notes-core.spec.ts` |
| EXT-03 | Ctrl+F find in note | The browser's | OpenKeep's find bar | `notes-core.spec.ts`, `find-in-note` |
| EXT-04 | Share dialog | Collaborators can all edit; no public link | Permission levels, public link | `collaboration`, `public-link` |
| EXT-05 | Selection menu | Keep's items | + bulk collaborator, merge | `bulk-actions` |
| EXT-06 | Settings | Keep's sections | + system theme, reminder times, protection, calendar feed, storage, danger zone | `checklists.spec.ts` (Keep default) |
| EXT-07 | Labels | A to Z, plain | Tree, colours, emoji, manual order | `labels-search` |
| EXT-09 | Board keyboard | Every card a tab stop | Roving stop + arrows | `keyboard-multiselect` |
| EXT-10 | Saved searches | None | Save search + drawer shortcuts | `saved-searches` |
| EXT-11 | Phone layout below 768px (search pill, 2-up grid, FAB, full-screen editor, bottom sheets, long-press) | Keep web's own narrow layout (NARROW-01..07) | On | `mobile.spec.ts` (with extras), `narrow.spec.ts` (default) |
| EXT-08 | Earlier batches | Sort menu, templates, protect, .md, print, file attachments, recording, word counts, list-item selection, list → bullets, composer archive | On | various |

## Reminders and sharing

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| REM-01 | Reminder menu | Card hovered | Click "Criar lembrete" | Square 302px box (1px `rgba(0,0,0,.2)`, menu shadow) at the button's corner: "Lembrar depois", a line on where reminders live, 35px Roboto 13 rows 5px apart (later today while ahead, tomorrow, next Monday) with the time right, "Escolher data e hora" behind a 15px clock; the pick view swaps in three underlined 250px fields (calendar; Manhã/Tarde/Final de tarde/Noite/Personalizado; repeat) and "Salvar" | Same; OpenKeep says reminders are kept in OpenKeep (Keep: Google Tasks); Keep's "O dia todo" is not offered | observed | Menu box exact, title 0.00%, rows 0.29%; pick box 300×239, footer 0.10% | P2 | `notes/ReminderPicker.tsx` | e2e | validated (integration line differs) | validated |
| SHARE-01 | Collaborator dialog | Note open | Click "Colaborador" | Takes the editor's place at its top: 600px, radius 8, "Colaboradores" (Roboto 18 w500) over a 15% rule; owner row (40px avatar in a 2px ring, bold name, "(Proprietário)", address `#5f6368`); add row with a 40px outlined ring and "Pessoa ou e-mail para compartilhamento"; 56px footer at 7% black with Cancelar / Salvar; Enter lines people up, Save sends, Cancel returns to the note | Same; with extras, the immediate dialog with roles and a public link | observed | Box identical (420,210,600×257); title, footer 0.00%, add row 0.24%, dark 0.00–0.22% | P1 | `notes/ShareDialog.tsx`, `notes/EditorModal.tsx` | `collaboration.spec.ts` | validated | validated |

## Onboarding and notices

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PROMO-01 | Notes | Dark theme never enabled | Load | "O tema escuro está disponível" card (Entendi / Ativar) at the head of the grid: 32px under the composer (20 below 600px), two columns wide, 24px above the sections; Google Sans 16/24 medium title, Roboto 14/20 #3c4043 words, 64px picture | Same; turning dark on anywhere retires it; the picture is OpenKeep's own; two of today's 16px-gutter columns (496px) where the old capture shows 488 (an 8px gutter Keep no longer uses); English wording translated | observed | title, words, buttons and corner 0.00%; top, caption and first card on Keep's pixels at 1280 and 480 | P3 | `notes/DarkThemePromo.tsx`, `routes/_shell/index.tsx`, `grid/NotesGrid.tsx` | `tips.spec.ts`, `a11y.spec.ts` | validated (artwork declared) | validated |
| PROMO-02 | Editor | First note opened | Open | "Novidade! Os lembretes agora estão no Google Tarefas" banner | Not applicable | observed | integration (Google Tasks) | P3 | — | — | validated (integration) | validated (integration) |

## OpenKeep extras switch

| ID | Screen | Precondition | Action | Expected (Keep) | Current (OpenKeep) | Evidence | Difference | Priority | Files | Test | Visual | Functional |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| EXTRA-01 | Account menu | — | Toggle "OpenKeep extras" | (Keep has none) | Off by default; persisted per account | — | — | P1 | `shell/AccountMenu.tsx`, `hooks/use-extras.ts`, settings schema + migration 0023 | e2e | validated | partial |
| EXTRA-02 | All | Extras off | Use the app | Keep's menus, shortcuts and flows only | Gated: sort, templates, markdown, note links, find, protect, merge, roles and public links, label tree and styles, saved searches, recording, files, the roving grid stop, the phone layout (EXT-01..11). Typed search operators still filter (no UI offers them) | — | Typed operators | P1 | many | e2e | validated | validated (operators documented) |
