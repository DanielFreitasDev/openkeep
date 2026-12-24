---
name: The React Compiler freezes what a component reads from a mutable object
description: editor.getHTML(), a page object or a module registry read during render keeps its first value, because the argument that identifies it never changes
type: project
category: gotcha
date: 2026-12-23
---
During render, read only props, state and hooks. Copy anything that changes in place into state, or read it in the parent and pass it down.

**Problem/Context:** the compiler memoizes an expression by its inputs. `editor.getHTML()`, `page.strokes.length` or `localMediaUrl(id)` have the same input on every render, so the value of the first one stays: a recording's address never moved from the local copy to the server's, and a count of strokes stayed at zero. It works in a component the compiler skipped (one that reads a ref in render, mutates props in a handler or has `try/finally`), so the same line can work in one file and not in the next.
**Also:** `new Date()` in render is memoized as well (keep "now" in state, set when a menu opens); a hook that writes refs during render is not compiled, so the object it returns is new on every render; `Icon.tsx` was not memoized and rebuilt its markup each time ([lost clicks](bug-unstable-ref-and-drag-eat-clicks.md)).
**Evidence:** both "with extras on" tests of `transcription.spec.ts` failed on a recording read from the registry in render, and passed with the address as a prop (2026-12-23); React 19.2, compiler 1.0.
