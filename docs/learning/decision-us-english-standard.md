---
name: Native US English is the repository standard
description: Everything committed is in US English; the maintainer's guides were adapted, and Portuguese is limited to translations and fixtures
type: feedback
category: decision
date: 2026-12-18
---
Write everything in this repository in native US English: code, comments, docs, commit messages and learning notes.

**Problem/Context:** the maintainer's engineering guides default to Brazilian Portuguese for commit messages, learning notes, README and ADRs, and a few files (`docs/ROADMAP.md`, `deploy/`) were written in Portuguese. OpenKeep is an international open-source project whose history and generated changelog are English.
**Why it matters:** mixed languages make the project harder to contribute to, and the guide defaults would pull new commits and notes back into Portuguese.
**How to apply:**
- The copies in `docs/guides/` are adapted to English; `docs/guides/README.md` lists every adaptation, so a re-sync must re-apply them.
- The only Portuguese allowed is the pt-BR locale files, `README.pt-BR.md` (a translation that follows `README.md`) and test fixtures that exercise Portuguese full-text search.
- Conversations with the maintainer may happen in another language; committed text stays in English.
**Evidence:** explicit instruction from the maintainer on 2026-12-18 ("everything in English, native US English, for anyone"). Applied the same day: `docs/ROADMAP.md`, `deploy/` and `.github/workflows/deploy-vps.yml` translated; `docs/guides/ENGINEERING.md` translated from the original guide.
