# Keep's strings: the literal text-parity reference

What keep.google.com says, per surface, state and language, so that CI can
check OpenKeep's wording character by character without Google.

| File | What it is |
|---|---|
| `catalog.json` | One entry per string: `id`, `surface`, `state` (the capture state it was read in), a semantic `selector`, the `channel` (`name` = accessible name, `text`, `placeholder`, `announcement`), and `openkeep` — the i18n key (with `params`; a param starting with `@` is another key), a `render` template, a `shortcutRow`, or a declared `deviation` with its reason. `keepRole`/`openkeepRole` record where the two apps use different ARIA roles. `dynamic` lists the date and time segments, each with a frozen `now` and the stamp's wall time `at`. |
| `en.json`, `pt-BR.json`, `es.json` | Keep's text for each id it was seen with in that language. An id missing from a file was not captured in that language. `provenance` names the source of every string that does not come from the default capture set named in `source`. |

No account data and no note content: the captures' account button, names,
emails and notes were left out; the only note text in the states is
synthetic and none of it is here.

## Sources

Read off keep.google.com on 2026-12-19 in Chrome, with the test accounts' language set to English, Portuguese
(Brazil) and Spanish (Spain) — Keep ignores `?hl=`:

- 17 UI states per language (board, collapsed drawer, composer, list composer, gear menu, card More menu, editor,
  editor More menu, palette, reminder menu, search screen, Archive, Trash, Reminders, Edit labels, keyboard
  shortcuts, Settings): accessibility tree, visible text, `aria-label`, tooltip and placeholder attributes;
- the keyboard-shortcuts dialog verbatim, per language;
- the visual audit's extra states in English and Portuguese (label picker, format bar, collaborators dialog,
  search with a query, label view);
- later probes: version history (`keep-details`), the reminder chip and the offline announcement (`keep-help`), the
  Copy to Google Docs snackbars, read online and offline (residual-share), the board without a connection in the three
  languages (offline announcement, the composer's renamed buttons);
- the Help Center article on screen readers (16914649) for "Checkboxes shown/hidden", which no capture shows;
- strings read earlier in December and pinned by the old `keep-wording.test.ts`, folded in here.

The captures themselves are private evidence and stay out of the repository.

## How it is checked

- `apps/web/src/i18n/keep-strings.test.ts` (part of `pnpm test`, so CI runs it): every entry's i18n value in every
  language against the reference, literally — no trim, no Unicode normalization, no case folding. A failure prints
  the scenario, the selector, the language, both strings (also escaped, so U+00A0 and U+202F are visible), the
  index of the first differing character and both code points. It also self-tests the comparison ("Criar uma
  nota…" is not "Criar uma nota...", a no-break space is not a space, an en dash is not a hyphen) and checks the
  `dynamic` segments with the clock frozen and the time zone pinned to America/Sao_Paulo.
- `e2e/tests/keep-strings.spec.ts` (Playwright, in all three languages): finds each element by role and Keep's
  name, reads the accessible name Chrome computed through the DevTools protocol and compares it with the same
  comparator (`scripts/parity/text-compare.mjs`), plus visible texts, placeholders, the live region and the
  shortcut keys.

An entry marked `pending` is recorded, not asserted (none at the moment: the reminder chip's stamps are asserted with the interface's own "Tomorrow").

## Adding or correcting a string

Read it off Keep in the account's language, copy it exactly (Keep's "…", U+00A0, U+202F before AM/PM, U+2019
apostrophes), add the text under its id in the language file — or a new catalog entry with where it shows and the
key OpenKeep renders it from — and run `pnpm --filter @openkeep/web test keep-strings`. Then mark the string as
verified in `docs/i18n/es-status.md` when it is Spanish.
