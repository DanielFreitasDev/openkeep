# Engineering guides

These are the engineering guides OpenKeep follows. They are generic references, written for any project, and copied into the repository so that every contributor and every AI coding agent works from the same rules on any machine. Project-specific rules live in [`AGENTS.md`](../../AGENTS.md); these guides supply the general practice behind them.

## Which guide, when

| Guide | Covers | Read it when | Start with |
| --- | --- | --- | --- |
| [ENGINEERING.md](ENGINEERING.md) | General practice: scope, design principles, errors, data, network limits, APIs, security (OWASP Top 10:2025), tests, review | Any code change | §3 before writing code, §4 scope, §14 tests, §18 review before delivering |
| [RESPONSIVENESS.md](RESPONSIVENESS.md) | Responsive layout, accessibility (WCAG 2.2 AA), performance and PWA criteria for web apps | Any change under `apps/web/`, and UI audits | "Validation scope": pick the profile for your task first, then read the sections it points to |
| [COMMITS.md](COMMITS.md) | Commit messages and Git actions | Every commit | §2–§3 language and wording, §9 rules for agents |
| [CONTEXT.md](CONTEXT.md) | `AGENTS.md`, `CLAUDE.md` and the learning base (`LEARNING.md`, `docs/learning/`) | Editing agent instructions, or recording a learning | Part 3 learning format, Part 5 normal workflow, Part 6 maintenance |

The guides are long on purpose. Read the section your task needs, not the whole file, and never import a whole guide into always-loaded agent context (`AGENTS.md`, `CLAUDE.md`).

## How they apply to OpenKeep

- **Engineering** is the baseline for every change. Two of its rules have concrete hooks here: every database pool carries connect, read and keepalive limits (`poolConfig()` in `apps/server/src/db/client.ts`, §8), and a bug gets a failing test before its fix (§14).
- **Responsiveness** applies almost entirely, because OpenKeep is an app-like PWA. Choose the validation profile in "Validation scope": a local fix checks a narrow and a wide width around the change, a new screen checks mobile, tablet and desktop, and only a cross-cutting change or an explicit audit runs the full matrix. The automated accessibility scan is `e2e/tests/a11y.spec.ts` (axe). The PWA sections apply to the capabilities OpenKeep has: installation, the service worker with cached reads, web-push reminders, the share target and the shortcuts. Offline *writes* are not a selected capability; the app is online-first with optimistic UI (see `docs/ARCHITECTURE.md`).
- **Commits** matter twice: semantic-release turns `feat`, `fix` and `perf` subjects into the public changelog, so subjects are written for that reader. The release mapping is in `AGENTS.md` under "Commits and releases".
- **Context** makes `AGENTS.md` the canonical entry point for every agent; `CLAUDE.md` only imports it and the learning index. Learnings are evidence-backed topic files in `docs/learning/`, each indexed by one line in `LEARNING.md`.

## Precedence

When two sources disagree, the higher one wins:

1. The maintainer's explicit request for the task.
2. `AGENTS.md` and the conventions already established in the code. They record deliberate project decisions; every guide here defers to them, and ENGINEERING §0 states it plainly: an explicit decision beats a generic principle.
3. The guide that owns the subject: COMMITS for commits, CONTEXT for agent files and learning, RESPONSIVENESS for UI quality criteria.
4. ENGINEERING, the general baseline.

Facts about a library, framework or tool come from the documentation of the version pinned in `pnpm-lock.yaml`, never from memory.

## Not copied

| Guide | Why it is not here |
| --- | --- |
| `STRUCTURE.md` | Directory layouts for Java/Spring projects. Its repository-root rules were applied once, on 2026-12-18: `.gitattributes`, the agent entries in `.gitignore`, `SECURITY.md` and Dependabot. OpenKeep keeps its own layout and file naming. |
| `UI.md` | Composition rules for shadcn/ui. OpenKeep ships its own component set, reproducing Google Keep. |
| `JAVA.md` | Java and Spring Boot. OpenKeep has no Java code. |

## Provenance and local adaptations

The maintainer's guide set is the source of truth. Every file here starts with a one-line "OpenKeep edition" note pointing to this page.

| File | Source revision | Copied | Local adaptations |
| --- | --- | --- | --- |
| ENGINEERING.md | `ENGENHARIA.md` 2.0, 2026-11-17 (Brazilian Portuguese) | 2026-12-18 | Translated to US English. Glossary reordered alphabetically. Brazil-specific references such as the LGPD kept with a short gloss. |
| RESPONSIVENESS.md | 1.1, 2026-09-13 | 2026-12-18 | None besides the edition note. |
| COMMITS.md | 1.1, 2026-09-13 | 2026-12-18 | Language policy switched from Brazilian Portuguese to US English (header, §2, §9, §10). Subject wording describes this repository's release-notes style (§3). Examples rewritten in English (§5, §7, §8). Attribution follows the repository's `Co-Authored-By:` trailers (§9). Pointer to the release configuration (§4). |
| CONTEXT.md | 1.1, 2026-09-13 | 2026-12-18 | Language defaults switched to US English (header, §1.4, §2.5, §5.6). Invocation, `LEARNING.md` index template, topic template and final status line translated (§0.4, §3.2, §3.3, §5.7). |

## Updating a guide

These files are copies, not forks:

1. Copy the new revision of the source over the file here (translate it, for ENGINEERING.md).
2. Restore the edition note on the first line.
3. Re-apply the adaptations listed above, then read the diff: whatever else changed is the new revision.
4. Update the provenance table.
5. Check that `AGENTS.md` and the section pointers on this page still match the guide's numbering.
6. Commit the update on its own, for example `docs(guides): update COMMITS.md to revision 1.2`.

## Adding a guide

Copy only guides that fit the stack. Add a row to every table on this page, point to the guide from `AGENTS.md` under "Guides and docs", and say why it applies.
