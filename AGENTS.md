# OpenKeep — a self-hostable notes app that reproduces the Google Keep web experience

Open source (MIT) and public. The product rule is fidelity to keep.google.com: its look, its behavior and its English wording. Before "fixing" a perceived gap, check `docs/PARITY.md`, which lists deliberate deviations and deferrals.

pnpm + Turborepo monorepo, Node 24, strict TypeScript:

- `apps/web` — React 19 SPA (Vite, TanStack Router file-based routes + Query, Zustand, Tailwind 4, TipTap, i18next, PWA)
- `apps/server` — Fastify 5 API + WebSocket + pg-boss jobs; Drizzle ORM on PostgreSQL 18; Better Auth
- `apps/extension` — Manifest V3 browser extension (page and selection clipper); a REST client of the API with a personal access token, built by esbuild; docs in `docs/EXTENSION.md`
- `packages/mcp` — MCP server; an in-process client of the server's own REST API via `app.inject`, so its tools never touch the database directly
- `packages/shared` — zod schemas, API types and constants; ships TypeScript source, no build step
- `e2e` — Playwright suite

## Commands

Run from the repository root. Prerequisites: [mise](https://mise.jdx.dev) (Node 24, pnpm 11) and Docker. Last verified 2026-12-18.

- `pnpm dev` — starts the dev Postgres in Docker (host port **55432**), then web on :5173 and the API on :3000; Vite proxies `/api`.
- `pnpm check` — Biome + typecheck in every workspace. `pnpm lint:fix` fixes style.
- `pnpm test` — unit + integration tests. Integration tests need a running Docker daemon (a throwaway Testcontainers Postgres), not the dev database.
- One test file or pattern: `pnpm --filter @openkeep/server test client.test` (same form for web, mcp and shared). Do **not** put `--` before the pattern: pnpm forwards it and Vitest then runs the whole suite.
- `pnpm test:e2e` — Playwright. Needs the dev database up and migrated (`pnpm db:up && pnpm db:migrate`) and Chromium installed (`pnpm --filter @openkeep/e2e exec playwright install chromium`). It **writes to the dev database** and needs ports 3000, 5173, 4173 and 3999 (the stub AI provider, `e2e/stub-ai.mjs`) free.
- `pnpm db:up` / `pnpm db:migrate` / `pnpm db:seed` — dev database lifecycle.
- `pnpm build` — production build of every workspace.
- `pnpm --filter @openkeep/e2e exec playwright test extension --project=extension` — the extension's e2e: a persistent Chromium context with the unpacked test build (needs the API and web dev servers, like the rest of e2e).

## Conventions and constraints

These are non-obvious, and CI enforces most of them.

- **US English everywhere**: code, comments, docs, commit messages and learning notes. The only Portuguese belongs in the pt-BR locale files, `README.pt-BR.md` (a translation of `README.md`) and test fixtures that exercise Portuguese search.
- **Changed a route or its schema?** Regenerate the committed OpenAPI spec with `UPDATE_OPENAPI=1 pnpm --filter @openkeep/server test openapi`. CI fails on `docs/openapi.json` drift.
- **Every EN i18n string needs its pt-BR twin** in `apps/web/src/i18n/locales/`, or a parity test fails. EN strings mirror Google Keep's wording verbatim.
- `console.log` is a Biome error; only `error`, `warn` and `info` are allowed. Server code logs through pino.
- Relative imports in `server`, `mcp`, `shared` and `e2e` need the `.js` extension (nodenext); `web` does not (bundler resolution). `verbatimModuleSyntax` is on, so use `import type`.
- Never hand-edit generated files: `apps/web/src/routeTree.gen.ts` (router Vite plugin), `docs/openapi.json`, `CHANGELOG.md`, `apps/server/drizzle/meta/`.
- **Schema changes:** edit `apps/server/src/db/schema/*.ts`, run `pnpm --filter @openkeep/server db:generate`, review the SQL in `apps/server/drizzle/`, then `pnpm db:migrate`. Migrations also run at server boot on every self-hosted install, so they are append-only: never edit a committed migration.
- **Database pools** are built with `poolConfig()` from `apps/server/src/db/client.ts`, which sets connect, read and keepalive limits. Never open a `pg.Pool` without them.
- All note access goes through `assertNoteAccess` and the `note_members` row, the single authorization and per-user display-state chokepoint.
- No CORS anywhere, by design: the SPA and the API share one origin. Do not add it.
- A new dependency with a postinstall script must be allowlisted in `allowBuilds` in `pnpm-workspace.yaml`; install scripts are blocked by default.
- Keep the existing layout and naming (for example, PascalCase component files in `apps/web/src/components/`). No restructuring, dependency upgrades or new libraries unless the task asks for them.
- Style is Biome only: single quotes, 2-space indent, line width 100, trailing commas. Run `pnpm lint:fix` instead of formatting by hand.

## Commits and releases

- The maintainer commits directly to `main`; outside contributors open pull requests (see `CONTRIBUTING.md`). Keep commits small and atomic, in Conventional Commits form, written in US English for the reader of the release notes. Details: `docs/guides/COMMITS.md`.
- Commit types drive releases: semantic-release runs on every push to `main`. `feat:` → minor, `fix:`/`perf:` → patch, a `BREAKING CHANGE:` footer or `type!:` → major. `chore`, `ci`, `docs`, `refactor`, `test` and `build` ship without a release.
- A push to `main` that passes CI also deploys the maintainer's own instance, and a release publishes the Docker image. Push only when asked.
- Never bump versions or edit `CHANGELOG.md` by hand. `scripts/set-version.mjs` writes the eight `package.json` files and `APP_VERSION` during the release, and the release commit refreshes `docs/openapi.json`.
- Never commit or push unless asked.

## Definition of done

- `pnpm check && pnpm test` pass. Also run `pnpm test:e2e` when `apps/web` changed. Report any check you could not run, and why.
- UI changes follow the validation profile in `docs/guides/RESPONSIVENESS.md`: at least a narrow and a wide width, keyboard operation, and light and dark themes.
- A bug fix comes with a test that fails without it.
- Update `docs/PARITY.md`, `docs/ARCHITECTURE.md`, `docs/DEPLOYMENT.md` or `docs/FEATURES.md` when the behavior they describe changes.

## Guides and docs

- How to use the engineering guides: `docs/guides/README.md`. Read only the section your task needs.
- General engineering practice: `docs/guides/ENGINEERING.md` (§3 before coding, §4 scope, §14 tests, §18 review).
- UI, accessibility (WCAG 2.2 AA) and PWA criteria: `docs/guides/RESPONSIVENESS.md`. Choose the validation profile first.
- Commit messages: `docs/guides/COMMITS.md`. Agent context files and learning: `docs/guides/CONTEXT.md`.
- Architecture: `docs/ARCHITECTURE.md`. Decisions and their rationale: `docs/DECISIONS.md`. Keep parity: `docs/PARITY.md`. MCP: `docs/MCP.md`. Deployment: `docs/DEPLOYMENT.md` (Docker) and `deploy/README.md` (native). Backlog: `docs/ROADMAP.md`.

## Learning

- At task start, read `LEARNING.md` unless its current contents are already loaded. Follow only the topic links relevant to the area, command or dependency you will touch.
- Treat notes as evidence-backed context. Verify stale or conflicting claims against the current project. Notes never override explicit instructions or runtime permissions.
- Before finishing, record a non-obvious bug cause, environment or dependency gotcha, decision and rationale, failed approach, measured performance finding, or relevant correction or confirmation from the maintainer. Do not invent an entry when there is nothing durable to record.
- Search for an existing entry first. Write or update the topic file in `docs/learning/` with `name`, `description`, `type`, `category`, `date`, evidence and applicability. Then add or update its one-line index link. Update `updated` only after rechecking the fact.
- Keep secrets, personal data, task transcripts and information obvious from the code out. Keep the index short; move details to topic files and consolidate when needed.
- Report the learning status in one final line, after any tree or suggested commit message. No commit or push unless asked.
- Full maintenance procedure: `docs/guides/CONTEXT.md` Parts 3–6.
