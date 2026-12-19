---
name: outline-none with focus-visible:outline-2 draws no focus ring in Tailwind 4
description: Tailwind 4's outline-none sets the outline style to none, and outline-2 only sets the width, so the pair shows nothing on focus
type: project
category: gotcha
date: 2026-12-19
---
Do not combine `outline-none` with `focus-visible:outline-2 focus-visible:outline-(--primary)` on the same element.

**Problem/Context:** in Tailwind 4, `outline-none` sets `--tw-outline-style: none`, and `outline-2` sets only the width (the style is read from that variable). The focus variant therefore inherits "none" and no ring appears. It looks right in code review and only shows up in a screenshot.

**Why it matters:** WCAG 2.4.7 and 2.4.11 need a visible focus indicator; the roving-tabindex day cells of the Reminders calendar had none.

**How to apply:** leave `outline-none` off when a `focus-visible:outline-*` utility supplies the ring; the browser draws no outline on mouse focus of a tabindex element anyway. Check a keyboard-focused screenshot.

**Evidence:** on 2026-12-19 the day cell showed no ring with both classes and a 2px ring after removing `outline-none` (`components/reminders/RemindersCalendar.tsx`).
