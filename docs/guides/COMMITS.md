> OpenKeep edition — copied from the maintainer's guide; provenance, local adaptations and the update procedure are in [README.md](README.md).

# Git Commit Standards

## Applicability and interoperability — revision 1.1 (2026-09-13)

This guide is independently usable. Companion guides are optional references: apply only the ones actually present and relevant to the task. A missing companion never requires installing the whole set, inventing its contents, or stopping work covered by this guide. Paths and project names in examples are templates, not facts about the current repository.

Honor the agent runtime's permissions and higher-priority instructions. Within project guidance, follow the explicit task, then applicable repository instructions and established conventions, then documentation for the installed version, then this guide's defaults. Existing insecure behavior is not a convention to preserve: fix it when in scope and report other findings. New-project defaults never authorize a dependency upgrade, migration, or restructuring of an existing project.

When guides are combined, topic ownership is: `COMMITS.md` for commit messages and Git actions; `CONTEXT.md` for `AGENTS.md`, `CLAUDE.md`, and project learning; `STRUCTURE.md` for file placement and build wiring; `JAVA.md` for backend implementation; `UI.md` for shadcn composition and APIs; `RESPONSIVENESS.md` for shared responsive/accessibility/PWA criteria. Product requirements decide whether PWA/offline is needed. Each guide retains the essentials needed when its companions are absent.

Mandatory rules apply within the requested scope. Validate changed behavior and concrete risks; use a full application audit only for a new application, a cross-cutting change, or an explicitly requested audit. Stop when the applicable acceptance criteria pass, or report a concrete environment blocker and the pending checks. Never claim an unexecuted check passed.

Deliver one report: outcome, relevant verification, and material limitations. Include a tree only for structural work and a suggested commit message when useful or requested; neither must be the last line. If the project learning workflow is active, put its short `LEARNING:` status last. Writing a suggested message never authorizes a commit or push.

---

Instructions for an AI agent that writes commits in this repository. Follow these rules unless a repository-specific configuration file (`CONTRIBUTING.md`, `.gitmessage`, `commitlint.config.js`) says otherwise. Repository conventions always win over this document.

**Language policy:** every commit message is written in native US English. See section 2.

---

## 1. Before You Commit

Run these checks first. Do not skip them.

1. `git status` — confirm which files are staged and which are not.
2. `git diff --staged` — read the actual change you are about to record.
3. `git log --oneline -15` — match the existing style of the repository (prefix format, capitalization, wording).

If the staged changes cover more than one logical concern, split them into separate commits after inspecting the diff. Use `git add -p` in an interactive session, or stage explicit files/hunks with a supported non-interactive method. Preserve pre-existing staged work and never include another person's changes without authorization.

**Never stage blindly.** Do not run `git add -A` or `git add .` without inspecting the result. These commands routinely capture build artifacts, `.env` files, credentials, editor settings, and debug output.

---

## 2. Language of the Commit Message

Commit messages are written entirely in **US English**: type, scope, subject, body and footers. The repository history, the generated `CHANGELOG.md` and the GitHub release notes are all English, and the project serves an international community.

| Element | Rule | Example |
| --- | --- | --- |
| Type | Fixed lowercase keyword | `feat`, `fix`, `refactor` |
| Footer keywords | Fixed keywords | `BREAKING CHANGE:`, `Closes:`, `Refs:`, `Co-authored-by:` |
| Scope | Optional lowercase noun: the module or area touched | `(server)`, `(web)`, `(mcp)`, `(deps)` |
| Subject | US English | `keep the caret when picking a note to link` |
| Body | US English, full sentences | the problem, the reason for the approach, side effects |
| Footer text after the keyword | US English | migration notes, explanations |

Additional rules:

- **Use American spelling:** `behavior`, `color`, `canceled`, `organize`.
- **Keep technical terms as the codebase and the team use them:** `endpoint`, `cache`, `deploy`, `token`, `caret`, `service worker`.
- **Write for the reader of the release notes.** The subjects of `feat`, `fix` and `perf` commits are copied verbatim into `CHANGELOG.md` and the GitHub release, so describe the change the way a user or a self-hoster experiences it.

---

## 3. Message Structure

```
<type>(<scope>): <subject>

<body>

<footer>
```

| Part | Required | Rule |
| --- | --- | --- |
| Type | Yes | Lowercase, from the table in section 4 |
| Scope | No | Lowercase noun in parentheses; the module or area touched |
| Subject | Yes | Lowercase after the colon, no trailing period; the complete header must be ≤ 72 characters |
| Blank line | Yes, if a body exists | Separates the subject from the body |
| Body | When the change needs it | Wrapped at 72 characters |
| Footer | When applicable | Breaking changes, issue references and trailers |

### Subject line — wording

OpenKeep subjects describe the change from the reader's side. Two forms are in use, and both are fine:

- the imperative: `keep the caret when picking a note to link`, `attach any file to a note (PDF, documents, archives, text)`;
- a plain present-tense statement of the new behavior: `search results mark the words that matched`, `a photo the camera turned is no longer squashed in the note`.

Avoid:

- ❌ `added caret handling` (past tense)
- ❌ `adding caret handling` (gerund)
- ❌ `update NoteEditor.tsx` (names the file, not the change)

### Subject line — formatting

- Start with a lowercase letter after the colon; proper nouns and code keep their case (`Escape`, `MCP`, `OAuth`, `` `poolConfig` ``).
- No period at the end.
- Count the complete first line, including type, scope, punctuation and spaces. The hard ceiling is 72 characters unless the repository configures another limit; shorter is better when it stays precise.
- Describe the change, not the file. `fix(auth): reject expired refresh tokens` beats `update auth.ts`.

### Body

Include a body whenever the change is not self-explanatory from the subject alone. Explain **why**, not **what** — the diff already shows what changed. Cover:

- The problem or motivation behind the change.
- Why this approach was chosen over the obvious alternative.
- Side effects, performance implications, or follow-up work that is still needed.

Skip the body for genuinely trivial commits (typo fixes, dependency version bumps, formatting).

---

## 4. Types

| Type | Use for |
| --- | --- |
| `feat` | A new user-facing capability |
| `fix` | A bug fix |
| `docs` | Documentation only |
| `style` | Formatting, whitespace, semicolons — no logic change |
| `refactor` | Restructuring that neither fixes a bug nor adds a feature |
| `perf` | A change made specifically to improve performance |
| `test` | Adding or correcting tests |
| `build` | Build system, bundler, or dependency changes |
| `ci` | CI configuration and pipeline scripts |
| `chore` | Maintenance that does not touch `src/` or tests |
| `revert` | Reverting a previous commit |

Under a Conventional Commits release policy, `feat` normally maps to MINOR and `fix` to PATCH; a breaking change normally maps to MAJOR. SemVer itself does not parse commits. The actual release tool configuration, including pre-1.0 behavior, is authoritative: in OpenKeep that is `.releaserc.json`, summarized in the "Commits and releases" section of `AGENTS.md`.

---

## 5. Breaking Changes

This guide's preferred policy marks them in two places: a `!` before the colon and a `BREAKING CHANGE:` footer explaining the migration path. Conventional Commits itself accepts either marker; follow a repository policy that uses only one.

```
feat(api)!: return timestamps as ISO 8601 strings

Unix epoch integers were ambiguous across time zones and forced every
client to reimplement the conversion.

BREAKING CHANGE: `created_at` and `updated_at` now return ISO 8601
strings instead of integers. Clients that parse these values as numbers
must be updated before the deploy. See MIGRATION.md.
```

---

## 6. Footers

```
Refs: #482
Closes: #17
Co-authored-by: Jane Doe <jane@example.com>
```

Use `Closes:` only when the commit fully resolves the issue. Use `Refs:` for partial or related work.

---

## 7. Atomic Commits

One commit, one logical change. Each commit should build and pass its tests on its own, so that `git bisect` and `git revert` stay useful.

Signals that a commit should be split:

- The subject joins independent changes with "and". The word alone is not a reason to split a cohesive change.
- The diff touches unrelated modules.
- You are bundling a formatting pass with a behavior change. Reformatting and logic changes always belong in separate commits — mixing them makes the real change invisible in review.

---

## 8. Examples

**Good**

```
fix(cache): release Redis connections when the timeout fires

Connections leaked whenever the call to the external service went past
the 5s limit, exhausting the pool after about 2,000 requests.

Closes: #331
```

```
refactor(parser): extract token validation into its own module
```

```
docs(readme): document the DATABASE_URL environment variable
```

```
perf(reports): cut dashboard queries with eager loading
```

```
fix: a checklist item dragged down lands where the pointer says
```

**Bad**

| Message | Problem |
| --- | --- |
| `fixed some stuff` | Past tense, says nothing |
| `Update UserService.ts` | Names the file, not the change; capitalized |
| `feat: add login and fix navbar and bump version` | Three commits pretending to be one |
| `WIP` | Not a description; squash before merging |
| `feat(auth): Added new authentication system.` | Past tense, capitalized, trailing period |
| `fix: fixing cart bug` | Gerund; says nothing about the effect |
| `feat: adiciona exportação de usuários` | Portuguese subject in an English repository |

---

## 9. Rules for AI Agents Specifically

- **Never commit without being asked.** Make the changes, report what you did, and let the human decide when to commit — unless they have explicitly told you to commit as you go.
- **Never push unless explicitly instructed.** Committing and pushing are separate decisions.
- **Never run `git commit --amend`, `git rebase`, `git reset --hard`, or force-push** on work you did not create in this session. These rewrite history that someone else may already have pulled.
- **Attribution follows the repository.** OpenKeep records AI pair-authorship with a `Co-Authored-By:` trailer, as most of its history does; keep that trailer and add no other promotional text.
- **Do not describe your process.** The commit records what changed in the codebase, not what you tried, retried, or how many attempts it took.
- **Do not invent issue numbers.** Reference an issue only when the human named it or you read it from the branch name or an existing file.
- **If a pre-commit hook fails, fix the underlying problem.** Do not use `--no-verify` to bypass it.
- **If a hook or message check fails,** inspect the reason and make a correction within the authorized commit task. Retry the same logical change without bypassing the gate. Ask only when resolving it requires a new decision, changing unrelated work, or an action outside the authorization.
- **Write the message in US English even when the conversation with the human is in another language.** The message language follows this document, not the chat.

---

## 10. Quick Checklist

- [ ] Changes inspected with `git diff --staged`
- [ ] Nothing secret, generated, or unrelated is staged
- [ ] Type is accurate and lowercase
- [ ] Subject is US English, lowercase after the colon, no period; complete header ≤ 72 characters (or the repository limit)
- [ ] Subject reads well in the release notes
- [ ] Body explains *why* (or the change is genuinely trivial)
- [ ] Breaking changes carry `!` and a `BREAKING CHANGE:` footer
- [ ] Commit is atomic and would pass tests on its own

## 11. Maintenance and verification

The 72-character ceiling and the subject wording are team preferences; repository configuration wins. Inspect actual staged bytes before every authorized commit. See [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) for the interoperable syntax. Revision 1.1 reviewed the examples and clarified the limits; it did not execute commits in a project.
