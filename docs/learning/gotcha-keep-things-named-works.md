---
name: Keep's Things model needs a named work for Books, Movies, Music and TV
description: Keep files a note under a media category only when it names a title or an artist; a note that only names the medium gets nothing, where OpenKeep's lexicon (tuned to a reader) files it
type: project
category: gotcha
date: 2026-12-19
---
Do not tune `things-lexicon.ts` toward Keep on media categories: Keep's model wants a named work or artist ("O Senhor dos Anéis", "Tom Jobim", "Breaking Bad"), and the held-out set, which records a reader's answer, files medium-only notes under the medium. The two cannot both hold.

**Problem/Context:** 18 notes classified by keep.google.com (pt-BR account). Every note naming a work or an artist got its category; none of six that only named the medium did: "Devolver o livro na biblioteca.", "A cena do filme foi linda.", "Sexta: cinema com a família; escolher um filme…", "Livro de receitas da vovó.", the cookbook-trip note and the week plan. Keep classifies archived notes too, about five minutes after a note is written; test notes need neutral titles, since a title such as "livros" is evidence itself.
**Why it matters:** two of those six are word for word in the held-out set as Books and Movies; a rule that matched Keep would have to drop them.
**How to apply:** treat Books/Movies/Music/TV on medium-only notes as the declared deviation in PARITY.md (12 of 18 exact, every Keep label found, precision 74%). Probe Keep with new notes before changing the classifier, and add what Keep answers to `things-reference.fixture.json`.
**Evidence:** `packages/shared/src/lib/things.test.ts` (reference and held-out notes, the pinned disagreements); DECISIONS #53.
