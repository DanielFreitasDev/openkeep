---
name: The Icon's .msym rule beats Tailwind's display utilities
description: .msym sets display outside any cascade layer, so `hidden`, `flex` and peer-* display variants on an <Icon> do nothing; put them on a wrapper
type: project
category: gotcha
date: 2026-12-19
---
Do not toggle an `<Icon>`'s display with Tailwind classes on the icon itself. Wrap it in a `<span>` and put `hidden`, `peer-checked:flex` and the like on the wrapper.

**Problem/Context:** `.msym { display: inline-flex }` in `styles/app.css` is unlayered CSS. Tailwind 4 emits its utilities inside `@layer utilities`, and unlayered rules win over any layer regardless of specificity. A `className="hidden peer-checked:flex"` passed to `Icon` lands on the `.msym` span and is ignored, so every state's glyph shows at once.

**Why it matters:** it fails silently: the classes are in the DOM and look right in review.

**How to apply:** see the label picker's checkbox (`components/labels/LabelPicker.tsx`): the drawn box and the two glyphs sit in wrapper spans that the native checkbox drives through `peer-checked`/`peer-indeterminate`. Colour, size and opacity utilities on the icon still work; only properties `.msym` sets (display, flex) are affected.

**Evidence:** `.msym` in `apps/web/src/styles/app.css` is outside `@layer`; found on 2026-12-19 while restyling the picker, before the first run.
