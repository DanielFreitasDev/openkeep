# Parity evidence: inventory, verifier, text tools

The maintainer needs traceable parity evidence: for each requirement its
origin, implementation, a reproducible scenario and the evidence, with
separate counts for the roadmap, tests, texts, visual parity and functional
parity. [MATRIX.md](MATRIX.md) and [../ROADMAP.md](../ROADMAP.md) stay the
human-written sources; everything here is derived from them or checks them.

## Files

| File | What it is | Edited by |
|---|---|---|
| `MATRIX.md`, `../ROADMAP.md` | The sources. MATRIX.md carries a generated summary block between `<!-- parity:summary:start -->` and `<!-- parity:summary:end -->`. | People (the summary: the generator) |
| `inventory.json` | One record per testable behavior (136 matrix rows, 71 roadmap checkboxes). | Generated |
| `id-map.json` | Legacy IDs (with their section) → uids; roadmap slugs → `R01…`/`RD01…`. Keeps old references resolvable. | Generated |
| `overlay.json` | Maintained fields merged on top of the sources: `patches` (per uid), `additions`, `removed` (with a reason), `overlaps` (roadmap item ↔ matrix rows), `roadmapUids` (pin a uid). | People |
| `baseline.json` | The original list, frozen on 2026-12-19. The verifier compares against it. | Frozen; replaced only with `--force` |
| `known-issues.json` | Marking gaps that existed when the baseline was frozen. The verifier tolerates exactly these and fails on any new one. | `verify --write-known-issues`, then only ever shrinks |
| `examples/*.json` | Three sample captures from `extract-texts` (see below). | Generated |

Scripts live in `scripts/parity/`; tests in `scripts/parity/tests/`.

## uids

- A matrix row's uid is its legacy ID (`SHELL-01`). Five legacy IDs appear in two
  sections (`COMP-01`, `COMP-02`, `COMP-03`, `SHELL-09`, `LIST-01`) with different
  meanings; those rows carry an anchor in the ID cell (`<a id="COMP-02.batch4"></a>`)
  and that anchor is their uid. A duplicated ID without an anchor gets
  `<ID>.<section slug>` and the generator warns.
- Roadmap uids: the 25 open boxes are `R01`–`R25` in file order (the order
  tracked externally); the 46 ticked ones are `RD01`–`RD46`. A uid never changes
  when a box is ticked: `id-map.json` (`roadmapSlugs`) remembers it by title.
  New boxes get the next free number. Renaming a title is a new slug: pin it to
  its old uid in `overlay.json` → `roadmapUids` (`{"<new-slug>": "RD09"}`).
- `id-map.json` → `legacy["COMP-02"]` lists every record that used that ID, with
  its section and `ambiguous: true` when there is more than one.

## Record fields

`uid`, `legacyId`, `kind` (`matrix-visual-functional`, `matrix-visual`,
`wording`, `bug`, `extras-gating`, `roadmap`, `extra`), `screen`,
`scenario {precondition, action}`, `expected` (Keep), `current` (OpenKeep),
`evidenceType` (`observed|documented|inferred|unverified`, `null` when the row
states none) plus the raw text, `difference {text, kind, declared}`
(`none|measurement|brand|integration|exclusion|undeclared`),
`implementation`, `visual`, `functional` (`status` = `pending|partial|validated|divergent|blocked`
or `na` for "—"/not stated; `raw` keeps the matrix's own words, `qualifier` the
parenthesis), `files`, `tests [{ref, file, title}]`, `manualProofs`
(`pixel-diff`, `probe`: proofs with no file in the repository),
`genericTestClaims` (`e2e`, `integration`: a claim that names no file),
`evidenceRefs`, `overlaps`, `notes`, `source {file, section, line, revision}`.
`revision` is the last commit that touched the source file when the inventory was
generated. The matrix's "deviation" is stored as `divergent`.
Roadmap records add `roadmap {status: open|done, title, lineText, impact, effort, doneDate}`.

Rows with no Implementation column get `implementation` from what the row says:
files listed → `implemented`; "Not applicable" → `not-applicable`; visual and
functional both pending/blocked → `pending`; roadmap boxes → `done`/`open`.

## Commands

```sh
pnpm parity:generate                  # rebuild inventory.json, id-map.json and the MATRIX.md summary
node scripts/parity/generate.mjs --freeze-baseline [--force]   # only to (re)freeze the baseline
pnpm parity:verify                    # the checks below; exit 1 on any error ( --verbose lists warnings and waivers, --json for machines )
node scripts/parity/verify.mjs --write-known-issues            # record today's waivable gaps
pnpm parity:test                      # node --test over scripts/parity/tests (fixtures with deliberately broken inventories)
```

Edit MATRIX.md or ROADMAP.md → `pnpm parity:generate` → commit the regenerated
files with it. CI runs `pnpm parity:test && pnpm parity:verify` as one step of
the `verify` job (not part of `pnpm test`). It needs no network, no Keep account
and no private file.

## What the verifier checks

| Check | Fails when |
|---|---|
| `duplicate-uid` | a uid appears twice |
| `baseline-missing`, `removed-no-reason`, `removed-but-present` | a baseline record is gone and not listed in `overlay.json` → `removed` with a reason |
| `validated-no-evidence` | visual or functional is `validated` and evidence is unverified or not stated |
| `validated-no-test` | validated, and no test, manual proof or test claim is cited |
| `test-file-missing`, `test-title-missing` | a cited test file (resolved against `e2e/tests`, `apps/*`, `packages/*`, `scripts`) or a quoted test title does not exist |
| `contradiction-difference` | visual and functional are both validated while Difference is non-empty, not a measurement and not declared brand/integration/exclusion |
| `contradiction-implementation`, `contradiction-not-applicable` | validated while the implementation is pending or not applicable; roadmap state vs implementation |
| `roadmap-state`, `roadmap-count` | a ROADMAP.md checkbox and its record disagree, or the counts differ |
| `stale-inventory`, `stale-id-map` | MATRIX.md, ROADMAP.md or overlay.json changed after generation, or the committed files differ from a fresh generation |
| `summary-mismatch` | the totals printed in MATRIX.md differ from the computed ones |
| `overlap-missing-proof`, `overlap-conflict`, `overlap-dangling` | see Overlaps |
| `id-map-unresolved`, `status-unknown` | a legacy ID resolves to nothing, or a status word is not in the vocabulary |

Warnings (never fail): `untraceable-test` (validated but only a generic claim or manual proof),
`functional-without-functional-test`, `inferred-validated`, `known-issue-resolved`.

The output keeps the counts apart: **original total** (the baseline), **additions**
(records not in the baseline), **removed** (declared, with reason), **wrongly marked**
(records with a marking error, split into known and new), **overlaps**, then the roadmap,
tests, texts, visual and functional counts.

**Overlaps.** A roadmap item that is also a matrix row counts in both, and each side
needs its own proof: a done roadmap record needs a test of its own, the matrix row a
test file. Declare them in `overlay.json` → `overlaps` (`{roadmap, matrix: [...], basis}`).
An open roadmap item overlapping a validated row is a conflict.

**Known issues.** Marking gaps present at the freeze (and overlap proofs) are listed in
`known-issues.json` so CI can start green without hiding them: they are counted every run, a
gap not listed fails, and a listed one that no longer applies is reported so it can be
deleted. Broken references (missing test files or titles) cannot be waived.

## Text tools

### Literal comparator: `scripts/parity/text-compare.mjs`

Exact comparison: no trim, no Unicode normalization, no case folding, no whitespace
collapsing. Three channels are compared separately: rendered text (`innerText`), accessible
name, and line breaks (line count, terminators such as `\n` vs `\r\n`, words per line). A
difference reports scenario, selector, locale, the UTF-16 and code point index of the first
differing character, the code points on both sides (`U+2026 HORIZONTAL ELLIPSIS`) and a short
escaped context.

```sh
pnpm parity:compare --expected-text "Criar uma nota…" --received-text "Criar uma nota..." --locale pt-BR
pnpm parity:compare --expected ~/keep-captures/board.json --received docs/parity/examples/board-pinned-and-list.json [--map pairs.json] [--json]
```

### OpenKeep-side extraction: `scripts/parity/extract-texts.mjs`

Needs the app running (`pnpm dev`, or a worktree's own `OPENKEEP_WEB_PORT`/`OPENKEEP_API_PORT`)
and Chromium for the e2e package. It signs up a synthetic account, seeds notes through the API,
runs the scenario's steps and writes JSON.

```sh
pnpm parity:extract --scenario scripts/parity/scenarios/board-pinned-and-list.json --out-dir tmp/parity [--runs 2]
```

`--runs 2` repeats the scenario on a fresh account and fails if the output differs. A scenario
(`scripts/parity/scenarios/*.json`) sets `route`, `viewport`, `locale`, `theme` (`light|dark`),
`timezone`, `clock` (fixed `Date`), `extras`, `seed.notes` (the API's create-note body), `ready`
and `steps`. A target is `{role, name, exact}`, `{label}`, `{placeholder}`, `{text}` or
`{testId}` (add `within` to scope, `nth` to pick). Steps: `click`, `dblclick`, `hover`,
`focus`, `type` (`text`, `clear`, `mode: fill`), `press` (`key`), `move` (`x`, `y`: park the
pointer), `wait` (`state`).

Output, per element: `selector` (`role=button[name="…"s]`, or a `css=` path when there is no role
and name; repeats get `>> nth=k`), `tag`, `role` and `accessibleName`/`accessibleDescription`
(Chrome's accessibility tree), `text` (innerText, line breaks kept), `placeholder`, `title`,
`ariaLabel`, `alt`, `value`; plus the page's `ariaSnapshot` (Playwright). The synthetic account's
email is written as `{{email}}` and UUIDs as `{{id}}`; nothing else is rewritten.

Limits: timestamps the server assigns (a note's "Edited" time) are not set by the seed body, so
a scenario that shows one will not be byte-stable; the browser clock is fixed with `clock`.
Hover tooltips are captured only if a step hovers first. Re-run `pnpm lint:fix` after writing
captures into the repository: Biome formats JSON.

### Plugging in the private Keep captures

Captures of keep.google.com stay outside Git. To compare, produce a file in the same shape as
an extraction (`{scenario: {name, locale}, elements: [{selector, text, accessibleName, …}]}`;
only `selector`, `text` and `accessibleName` are read), from the same scenario (same data,
viewport, locale, fixed clock), and run `parity:compare` with Keep as `--expected` and the
OpenKeep capture as `--received`. Elements pair on `selector`; where the accessible name itself
differs the selectors differ too, so list the pair in a `--map` file
(`{"role=button[name=\"Arquivo\"s]": "role=button[name=\"Arquivadas\"s]"}`) and the difference is
reported at character level instead of as two missing elements. Findings go into the matrix as
usual; the inventory only tracks them once MATRIX.md does.
