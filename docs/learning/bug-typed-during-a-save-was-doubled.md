---
name: What is typed while a save is on its way was typed on that save's text
description: The second save named the text before the first one as its base, so the merge took the first one's words for another device's and kept them twice
type: project
category: bug
date: 2026-12-23
---
Writing offline, or during a blink of the network, and going on while the first save after it was on its way doubled the words: "zero one two" became "zero one two one".

**Problem/Context:** a write made offline carries the text it was made on, and the server merges the two when its own copy has moved (DECISIONS #75). A later write inherited that text from the earlier one, which is right while the earlier one waits: it is stood in for and never sent. Once it had left, the server had its words, the later write still named the text before them, and the merge kept both.
**Why it matters:** it needs one tab, one drop of the connection and a line slow enough for a save to take longer than a pause in the typing. The board showed the doubled text as if it had been typed.
**How to apply:**
- A text write inherits the base of the last one made in this page only while that one has not been sent (`madeOn` in `lib/note-mutation-defaults.ts`). In any other case, on its way, left by a page that closed, lost, the server may have the text, so the later write is based on it and the earlier one is sent again as it was. Sent twice it changes nothing, unless somebody has written in between: the server leaves a text alone that it already has.
- An earlier write that is refused in the end hands its own base to those typed over it (`handBack`), or the merge would take the words the server refused for ones it had deleted.
- A test with a server that answers at once does not see any of this: hold the first save back (`page.route` with a delay, or a promise in the fake `fetch`).
**Evidence:** measured on version 1.61.0 with the server's own `mergeText`; `lib/note-outbox.test.ts` "what is typed while a write is on its way was typed on that one"; `e2e/tests/local-first.spec.ts` "words typed while the first save after a reconnection is on its way are kept once".
