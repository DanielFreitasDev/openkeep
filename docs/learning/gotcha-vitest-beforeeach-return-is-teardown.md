---
name: A value returned from a Vitest hook is called as its teardown
description: beforeEach(() => mock.mockReset()) returns the mock, which Vitest then calls after the test — a mock that throws fails every test
type: project
category: gotcha
date: 2026-12-19
---
Vitest (4.1) treats a function returned from `beforeEach` as that hook's cleanup and calls it after each test.

**Problem/Context:** `beforeEach(() => getNote.mockReset())` returns the mock itself (`mockReset()` returns `this`). After each test Vitest called the mock, whose implementation that test had set to throw, and the test failed with the thrown error and no assertion diff — even though every assertion had passed.
**How to apply:** write hooks with a block body when the expression returns something callable: `beforeEach(() => { fn.mockReset(); });`. Suspect this when a test fails with an error the test itself expected and caught.
**Evidence:** `apps/server/src/modules/webhooks/payload.test.ts` failed 4/5 with the arrow form and passed 5/5 with the block form, code unchanged (2026-12-19).
