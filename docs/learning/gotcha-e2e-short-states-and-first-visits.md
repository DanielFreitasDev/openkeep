---
name: E2E: states that last a second, first visits to a route, and focus
description: Short states are missed on a busy machine, a first visit still has the old view mounted, and a scripted focus is not focus-visible
type: project
category: gotcha
date: 2026-12-23
updated: 2026-12-24
---
Tests that pass alone and fail in a loaded run were mostly asserting something that had already gone, or acting on a view that had not come yet.

- **A state that lasts a second** (an upload bar, a pager that hides during a stroke) must be recorded in the page with a `MutationObserver`, or held open by keeping the server's answer in a route until the test has looked (`sync.spec.ts`, `audio.spec.ts`).
- **A card on the board is not yet a note on the server.** It shows as soon as the composer closes, and a test that then looks for its id may ask for `/api/notes/undefined`. Unless the composer is what is tested, make the note with `seedNote`, which returns the id.
- **On the first visit to a route its code is still loading:** the address, the heading and the header change first while the old view, with its own composer, is still there. Wait for something only the new view has.
- **The closed composer takes the focus once as the app loads** (Keep does this). A test that starts with `j` types a "j" into it: focus something else first.
- **`:focus-visible` does not match a `.focus()` made after a mouse click.** Reach the control with `Tab` to see its ring.
- **A row dragged in one jump counts as a sideways drag.** Move in steps, down first (`dragRowTo` in `checklists.spec.ts`).
- **An element with `opacity: 0` is visible to Playwright; one with `visibility: hidden` leaves the role tree** (Refresh while its spinner turns).
- **While a dialog is open, cards are out of the role tree,** so `toHaveCount(0)` on a card's control passes for the wrong reason.
- **A view that is leaving still answers.** `switchView` keeps it on the screen for 100 ms, and a loose name ("friend@example.com") found the × of the box that was fading and pressed it. Name the control exactly.
- **After `Tab` the focus may be on Base UI's guard for one frame** (`data-base-ui-focus-guard`), which hands it on in a `requestAnimationFrame`: wait for that before reading `document.activeElement`.
**How to apply:** after the screen changes, a test that reads the server waits for the server's answer (`waitForResponse`, `expect.poll`), not for a fixed time.
**Evidence:** the runs of 2026-12-22 and 23 on three isolated stacks; each failure's `error-context.md` showed the page already past, or not yet at, the asserted state.
