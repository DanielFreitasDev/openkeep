@AGENTS.md
@LEARNING.md

# Claude Code

Shared project instructions are owned by `AGENTS.md`, imported above; keep shared rules there when updating instructions. The learning index is imported too: open only the `docs/learning/` topics relevant to the task.

- Project skills in `.claude/skills/`: `/verify` runs the full local gate (check, tests, e2e when web files changed, OpenAPI drift, i18n parity); `/db-migration` walks a Drizzle schema change end to end.
- A PostToolUse hook in `.claude/settings.json` runs `biome check --write` on every file Claude writes or edits, so formatting fallout is fixed as you go.
