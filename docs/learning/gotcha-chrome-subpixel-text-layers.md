---
name: Chrome drops subpixel text in OpenKeep's popups unless the text sits on its own opaque background
description: Keep's menus and dialogs show colour-fringed (subpixel) text, and OpenKeep's came out greyscale; the cause is compositing, which half-pixel positions and modal backdrops also affect
type: project
category: gotcha
date: 2026-12-19
updated: 2026-12-23
---
In pixel diffs against keep.google.com, a popup's text can differ by up to about 40 levels everywhere while sitting at the same place. Keep's text is subpixel-antialiased, with colour fringes. OpenKeep's came out greyscale.

**Problem/Context:** on a low-DPI screen, Chrome draws text with subpixel antialiasing only where it can prove the background under the text is opaque. Three things broke that in OpenKeep:
- **Modal menus.** Base UI's modal `Menu` adds an invisible full-page backdrop. The backdrop overlaps the header and the drawer, which are composited, so it is composited too. Every menu above it then gets its own non-opaque layer.
  - Keep's menus are not modal: the page scrolls under them and a click elsewhere goes through. Every `Menu.Root` is `modal={false}` now.
- **A shadowed or round-clipped popup.** Under a popup with a `box-shadow`, or `overflow: hidden` with a radius, the popup's own background does not count as opaque for its text.
  - Text keeps subpixel antialiasing only if each block of text sits on its own background, inside the popup: the header, the subtitle, and a list with `background-attachment: local`. See `VersionHistoryDialog.tsx`.
- **Fractional positions.** Keep centres dialogs on a half pixel: x = 499.5 at a 1440 window, and 523.5 for the narrower English history. Text drawn at 524 instead of 523.5 rasterizes differently.

**Why it matters:**
- These read as font or colour differences and invite the wrong fixes (weights, colours, letter-spacing).
- `Math.round` in a probe hides the half pixel: an early probe reported Keep's dialog at x=500.

**How to apply:**
- Count fringed pixels (max − min channel > 24) per region of both captures to see which mode each side drew. Fringed text on both sides means the cause is position. Otherwise it is compositing.
- List composited layers and their reasons over CDP: `LayerTree.enable`, then `LayerTree.compositingReasons`. In the evidence tools this is `layer-reasons.mjs`.
- Try fixes on the live DOM before editing code. `ok-lcd-variants.mjs` and `ok-layer-variants.mjs` swap styles and count fringes.
- Read positions with decimals (`toFixed(3)`), and crop both captures with the same `Math.floor`.
- Keep's secondary lines fade through `opacity`, which keeps them greyscale. A translucent colour would draw them subpixel.

**Evidence:** on 2026-12-19, the card menu's rows went from 13% of pixels differing (up to 40 levels) to 0.00% once menus were non-modal. The history's title and subtitle went to 0.00% in both themes after the opaque-background and half-pixel changes.

**Correction (2026-12-19, audit phase 2):** the composer's collapsed hint is the exception that cuts the other way. An earlier probe read Keep's hint as subpixel (709 fringed pixels) and OpenKeep's hint layer got its own opaque background to match. The phase-2 audit, which captured both apps with the same tool, found Keep's hint greyscale in every capture (0 fringed pixels in all four combinations, both runs) and OpenKeep's subpixel (546). The background was removed again. When two Keep measurements disagree, trust the capture made with the same tool, viewport and mouse position as OpenKeep's, and record the other.

**Addition (2026-12-19, the pin tip band):** a rounded corner on the box that paints the text's own background is enough to turn the text greyscale, even with no shadow, clip or backdrop in play. The band atop the open note had `rounded-t-lg` and its words came out greyscale (937 coloured pixels, channel spread 0.002) where Keep's are subpixel (1,311, spread 0.151). Painting the blue as a separate rounded layer behind the words, on a band box with square corners, gave exactly Keep's 1,311 pixels and spread; a `clip-path` gave the same words but clipped the band's fractional top edge with antialiasing. The other way round, Keep draws the band's "Got it" greyscale: `opacity: 0.999` on the button reproduces it pixel for pixel (206 pixels), `will-change: transform` nearly (199). Measure the mode per text run (each channel's coverage against the background) before choosing.

Still open: text inside the history's scrolling list stays greyscale. Its icons and scroller get their own overlap layers, and none of the variants tried made them fringe as Keep's do.

**Also (2026-12-19, SHARE-02's "Shared from" band):**
- Keep itself is not consistent: the same band's white words were greyscale on the English test account's board and subpixel on the Portuguese one's, depending on whether Keep's page happened to composite the card. A fixed choice matches one capture; OpenKeep draws them greyscale.
- Do that with an opacity just under 1 on the words (`opacity-[0.999]`), not with a compositing layer: `will-change-transform` on the band also turned the text of every card painted after it greyscale (the Portuguese board's reminder chip went from 372 fringed pixels, as Keep's, to 0), and changed their hover shadows by 1–2 levels.
- Chrome dithers CSS gradients, and the dither pattern depends on the layer the gradient is rasterized in. Two correct renders of the same wash differ by 1–2 levels in about half their pixels (Keep's two pages: 11,723 of 27,808 band pixels). Report counts above 2 levels alongside "any change" before calling a gradient different.
- Hover states need a browser that reports `(hover: hover)`. A CDP-driven Chrome on a virtual display without a pointer reports `none`, and OpenKeep's no-hover rules (the reminder chip's ×, card toolbars) apply; start the capture browser with `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4`.
**Evidence (addendum):** `notes/SharedFromBand.tsx`; e2e `sharing-first-open.spec.ts` ("SHARE-02: the band and the question have Keep’s boxes"); the band at rest went from 22,301 changed pixels (1,134 above 40 levels) to 10 above 40 with greyscale words (English capture, avatars masked); fringe counts of the band's words and of a later card's chip text with no change, a layer, and the opacity (2026-12-19).

**Also (2026-12-23, the reminder picker):** all of Keep's reminder box (menu, date and time, repeats, their lists) is greyscale, and the bands atop a note are subpixel. Inside a greyscale box, an opaque background on the calendar's *cells* turned their words subpixel again; the colour belongs on the `tbody`. Two layout traps of the same box: `w-fit` on an absolutely placed list shrinks to the narrow field that contains it (use `w-max`), and `scrollIntoView` also scrolls sideways and every ancestor (set the list's own `scrollTop`).
