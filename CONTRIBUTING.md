# Contributing to OpenKeep

Thanks for your interest in OpenKeep! This guide takes you from a fresh clone to a merged pull request.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security issues go through the private process in [SECURITY.md](SECURITY.md), never through public issues.

## Before you start

- **Google Keep is the spec.** For anything a user sees, keep.google.com decides the look, the interaction and the English wording. Check [`docs/PARITY.md`](docs/PARITY.md) before "fixing" a difference: many are deliberate or deferred.
- **Open an issue first** for features and larger changes, so we can agree on the approach before you invest time. Small, obvious fixes can go straight to a pull request.
- The backlog lives in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Development setup

Prerequisites: [mise](https://mise.jdx.dev), which pins Node 24 and pnpm 11, Docker with Compose v2, and the Tesseract OCR command line (`apt install tesseract-ocr tesseract-ocr-por tesseract-ocr-spa`; the OCR tests and `ocr.spec.ts` run it for real, and accept the English pack alone).

```sh
git clone https://github.com/DanielFreitasDev/openkeep.git
cd openkeep
mise install
pnpm install
cp .env.example .env   # then set BETTER_AUTH_SECRET: openssl rand -base64 33
pnpm dev               # Postgres on :55432, API on :3000, web on :5173
```

Open http://localhost:5173 and create an account, or run `pnpm db:seed` for a demo account (`demo@openkeep.local` / `demo-password`) with a sample board.

## Where things live

| Path | What it is |
| --- | --- |
| `apps/web` | React 19 single-page app (Vite, TanStack Router and Query, Zustand, Tailwind 4, TipTap) |
| `apps/server` | Fastify 5 API, WebSocket realtime and pg-boss jobs; Drizzle ORM on PostgreSQL 18; Better Auth |
| `packages/mcp` | The MCP server that lets AI assistants use OpenKeep |
| `packages/shared` | zod schemas, API types and constants shared by everything else |
| `e2e` | Playwright end-to-end suite |
| `docs` | Architecture, decisions, parity checklist, deployment, MCP guide, OpenAPI spec |

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains how the pieces fit together, and [`docs/DECISIONS.md`](docs/DECISIONS.md) explains why.

## Making a change

The conventions the codebase follows, and the rules CI enforces, are listed in [`AGENTS.md`](AGENTS.md), the shared entry point for people and AI coding agents alike. The ones that trip people up most:

- Every new English UI string needs its Brazilian Portuguese twin in `apps/web/src/i18n/locales/`; a parity test enforces it.
- Changing an API route or its schema means regenerating the committed spec: `UPDATE_OPENAPI=1 pnpm --filter @openkeep/server test openapi`.
- A database change is a new Drizzle migration. Never edit a committed migration: self-hosted instances run them at boot.
- No `console.log`, and relative imports outside `apps/web` end in `.js`.

For general engineering practice (scope, error handling, security, tests) and UI quality criteria, see the guides in [`docs/guides/`](docs/guides/README.md).

## Testing

| Command | What it runs |
| --- | --- |
| `pnpm check` | Biome lint and format, plus TypeScript, in every workspace |
| `pnpm test` | Unit and integration tests; integration tests start a throwaway Postgres with Testcontainers, so Docker must be running |
| `pnpm test:e2e` | The Playwright suite against the dev stack (it writes to the dev database) |
| `pnpm --filter @openkeep/web test <pattern>` | One file or pattern in one workspace (no `--` before the pattern) |

A bug fix comes with a test that fails without it. For UI changes, also try a phone-sized and a desktop-sized window, keyboard-only operation, and both light and dark themes.

## Commit messages

OpenKeep uses [Conventional Commits](https://www.conventionalcommits.org/) in US English, and [semantic-release](https://semantic-release.gitbook.io/) turns them into versions and release notes:

| Type | Effect |
| --- | --- |
| `feat:` | New feature, minor release |
| `fix:`, `perf:` | Bug fix or speed-up, patch release |
| `feat!:` or a `BREAKING CHANGE:` footer | Major release |
| `docs:`, `test:`, `refactor:`, `chore:`, `ci:`, `build:` | No release |

Subjects appear verbatim in the changelog, so write them for its reader: lowercase, no trailing period, at most 72 characters, describing what changes for users, for example `fix: a checklist item dragged down lands where the pointer says`. The full convention is in [`docs/guides/COMMITS.md`](docs/guides/COMMITS.md). Never bump versions or edit `CHANGELOG.md` by hand; the release pipeline does both.

## Pull requests

1. Fork the repository and branch from `main`.
2. Keep the pull request focused on one change, and fill in the template, including the Keep parity section.
3. Run `pnpm check` and `pnpm test`, plus `pnpm test:e2e` for UI changes. CI runs the same gates, a production Docker build and a dependency audit.
4. Update the docs the change affects: `docs/PARITY.md`, `docs/FEATURES.md`, `docs/ARCHITECTURE.md` or `docs/DEPLOYMENT.md`.

## Translations

OpenKeep ships English (the base), Brazilian Portuguese (`pt-BR`) and Spanish (`es`). The language is picked from the browser's preferred languages (`es-MX` reads as `es`, `pt-PT` as `pt-BR`), and English is the fallback.

**Files.** `apps/web/src/i18n/locales/<code>/` holds one JSON file per namespace (`common.json`, `notes.json`, …), with the same file names in every language. Adding a language takes two steps: copy the `en` folder to `locales/<code>/` and translate the values, then add one entry to `LOCALES` in `apps/web/src/i18n/locales.ts` (code, native name, the date-fns locale, the word for "yesterday", the creation tooltip and the version-history date pattern). Nothing else needs to change: `index.ts` loads every registered folder.

**The parity test.** `apps/web/src/i18n/parity.test.ts` runs for every registered language and fails when a folder is not registered, a file is missing, a key is missing or extra, a `{{placeholder}}` differs from English, a value is empty, or a plural key lacks a form its language needs. Run it with `pnpm --filter @openkeep/web test parity`. When English gains a key, every other language needs its twin in the same change.

**Plural rules.** Plurals use i18next suffixes chosen by `Intl.PluralRules`: `key_one` and `key_other` always, and `key_few`, `key_two` or `key_zero` where the language needs them (look yours up with `new Intl.PluralRules('<code>').resolvedOptions().pluralCategories`). `key_many` is optional in Spanish and Portuguese, where it only covers exact millions ("1 000 000 **de** notas"); the Spanish files include it. Keep `{{count}}` in every form that shows the number.

**Keep's wording.** Where Google Keep has the same surface, use Keep's own translation, punctuation included (the single "…" character, "Crear una nota…"), not a free one. Strings for features Keep lacks are free translations in natural, neutral language. English strings never change for a translation.

**Verifying against keep.google.com.** Open `https://keep.google.com/?hl=<code>` (for example `?hl=es`) with an account, or set the account language to it if the parameter is ignored, and read the wording off the screen: menus, tooltips (hover), dialogs, empty states and the keyboard-shortcut help. Copy each string exactly — Keep's "…", no-break spaces (U+00A0), the narrow no-break space before AM/PM (U+202F) and its curly apostrophes are part of it. Record what you verified in `docs/parity/keep-strings/<code>.json` with its catalog entry (see [docs/parity/keep-strings/README.md](docs/parity/keep-strings/README.md)); `apps/web/src/i18n/keep-strings.test.ts` then compares OpenKeep's string with it character by character. Machine-written or unverified strings are listed in `docs/i18n/<code>-status.md` (see `es-status.md`); update it as you verify.

Open an issue before starting a new language so two people do not translate the same one.

## AI-assisted contributions

AI coding agents are welcome collaborators. [`AGENTS.md`](AGENTS.md) gives them the project rules, and [`LEARNING.md`](LEARNING.md) collects the traps earlier work ran into. You remain responsible for every line you submit: review it, run the checks, and make sure you can explain it.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
