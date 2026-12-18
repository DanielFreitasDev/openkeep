# Contributing to OpenKeep

Thanks for your interest in OpenKeep! This guide takes you from a fresh clone to a merged pull request.

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security issues go through the private process in [SECURITY.md](SECURITY.md), never through public issues.

## Before you start

- **Google Keep is the spec.** For anything a user sees, keep.google.com decides the look, the interaction and the English wording. Check [`docs/PARITY.md`](docs/PARITY.md) before "fixing" a difference: many are deliberate or deferred.
- **Open an issue first** for features and larger changes, so we can agree on the approach before you invest time. Small, obvious fixes can go straight to a pull request.
- The backlog lives in [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Development setup

Prerequisites: [mise](https://mise.jdx.dev), which pins Node 24 and pnpm 11, and Docker with Compose v2.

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

OpenKeep ships English and Brazilian Portuguese. English strings mirror Google Keep's wording; the Portuguese file mirrors the English keys one to one. To propose another language, open an issue first.

## AI-assisted contributions

AI coding agents are welcome collaborators. [`AGENTS.md`](AGENTS.md) gives them the project rules, and [`LEARNING.md`](LEARNING.md) collects the traps earlier work ran into. You remain responsible for every line you submit: review it, run the checks, and make sure you can explain it.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
