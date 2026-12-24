---
name: A "#84" in a commit message becomes "closes #84" in the release notes
description: The release notes generator takes any number after a hash, and "gh-" inside a word, for an issue; write "decision 84"
type: project
category: gotcha
date: 2026-12-24
---
semantic-release takes every `#<number>` of a commit message for an issue. `(DECISIONS #84)` came out as "closes #84", with a link to an issue that does not exist: 12 lines of v1.62.0 and 32 of the releases before it. For GitHub the prefix `gh-` counts as well, so "high-severity" gave "closes hi#severity".

**How to apply:** in a commit message write "decision 84", and keep `#` for issues and pull requests that exist (`Refs:`, `Closes:`). What is already published stays: `CHANGELOG.md` is generated and never edited by hand.
**Evidence:** the notes of v1.62.0; `issuePrefixes` in `lib/hosts-config.js` of `@semantic-release/release-notes-generator`.
