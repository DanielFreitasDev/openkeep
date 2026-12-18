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

## Next

1. Hover, card menu and select states; editor open/close; the accent edit,
   reload and focus check of the first scenario.
2. Gate the remaining OpenKeep-only features behind the extras switch.
3. Narrow widths: Keep web shows its desktop layout squeezed (rail sidebar,
   full-width single column, horizontal overflow at 390px) — replace the
   Android-style default and keep that layer behind the switch.
4. Dark theme, list view, English, and the remaining screens.
