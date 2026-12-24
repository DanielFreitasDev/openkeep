import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isPhoneLayout } from '../lib/layout.js';

/** Gap between the anchor and the tooltip, in px: Keep hangs it right off the button's foot. */
const GAP = 0;
/** How long the pointer must rest on an anchor before the tooltip appears. */
const OPEN_DELAY = 200;
/**
 * The Google bar's own tooltips (main menu, logo, search; `data-tooltip-kind=
 * "bar"`): Keep shows them about 545ms after the pointer arrives — 270ms later
 * than its toolbar tips, whichever was shown before — 4px under the control,
 * at least 8px from the window's edges, in Roboto 12 medium spaced 0.8px.
 * 520ms of timer reads as 543–549ms in the audit's sampler, like Keep's.
 */
const BAR_OPEN_DELAY = 520;
const BAR_GAP = 4;
const BAR_EDGE = 8;
/**
 * Moving to another anchor within this window re-opens instantly — Keep's
 * toolbars feel immediate once the first tooltip has been seen.
 */
const GROUP_WINDOW = 500;

interface Anchor {
  label: string;
  rect: DOMRect;
  bar: boolean;
}

/**
 * Single delegated tooltip layer, driven by the `data-tooltip` attribute.
 *
 * Delegation (rather than a wrapper component) is deliberate: `data-tooltip`
 * is a plain DOM attribute, so it rides through Base UI `Popover.Trigger` /
 * `Menu.Trigger` untouched — no render-prop composition, which is unreliable
 * in @base-ui/react 1.6 (see IconButton).
 */
export function TooltipHost() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let target: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastClosedAt = 0;
    // Shown for the focus rather than for the pointer, which can then come and
    // go over anything without a tooltip of its own.
    let held = false;
    let pressing = false;

    const hide = () => {
      if (timer) clearTimeout(timer);
      if (target) lastClosedAt = performance.now();
      target = null;
      held = false;
      setAnchor(null);
      setPos(null);
    };

    const open = (el: HTMLElement) => {
      const label = el.dataset.tooltip;
      if (!label || !el.isConnected) return;
      setPos(null);
      setAnchor({
        label,
        rect: el.getBoundingClientRect(),
        bar: el.dataset.tooltipKind === 'bar',
      });
    };

    const onOver = (e: PointerEvent) => {
      // Touch already has long-press behaviour; a hover tooltip only gets in
      // the way there.
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tooltip]') ?? null;
      if (el === target || (!el && held)) return;
      if (timer) clearTimeout(timer);
      held = false;
      if (!el) {
        hide();
        return;
      }
      target = el;
      if (el.dataset.tooltipKind === 'bar') {
        timer = setTimeout(() => open(el), BAR_OPEN_DELAY);
        return;
      }
      const instant = performance.now() - lastClosedAt < GROUP_WINDOW;
      if (instant) open(el);
      else timer = setTimeout(() => open(el), OPEN_DELAY);
    };

    const onFocusIn = (e: FocusEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tooltip]') ?? null;
      // Only keyboard focus — a click already focuses the button, and Keep
      // does not show a tooltip over what you just pressed. The reminder box's
      // buttons also show theirs when the box itself gives them the focus,
      // which in the phone layer's sheets would only be in the way; so does the
      // Collaborator button, as late as under the pointer (`rest`).
      const given = el !== null && 'tooltipOnFocus' in el.dataset && !pressing && !isPhoneLayout();
      if (!el || !(given || el.matches(':focus-visible'))) {
        hide();
        return;
      }
      if (timer) clearTimeout(timer);
      target = el;
      held = given;
      if (!given) {
        open(el);
        return;
      }
      if (el.dataset.tooltipOnFocus === 'rest') {
        timer = setTimeout(() => open(el), OPEN_DELAY);
        return;
      }
      // What gave it the focus may be moving it too: a view on its way in, or
      // a list that went and let the rest close up.
      requestAnimationFrame(() => {
        if (target === el) open(el);
      });
    };

    const onPress = () => {
      pressing = true;
      hide();
    };
    const onRelease = () => {
      pressing = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerdown', onPress, true);
    document.addEventListener('pointerup', onRelease, true);
    document.addEventListener('pointercancel', onRelease, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('pointerup', onRelease, true);
      document.removeEventListener('pointercancel', onRelease, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Measure the popup, then place it below the anchor (above when it would
  // overflow), kept inside the viewport.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!anchor || !popup) return;
    // Keep centres a toolbar tip with its whole-pixel offsetWidth, so a bubble
    // lands on a half pixel whenever that width is odd (measured: 295.5 for a
    // 162.73px bubble under a 34px button at 360), and hangs it off the
    // control's exact foot (366.88 under an editor button at 332.88). The
    // text is drawn there, and it rasterizes differently a half pixel over.
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const r = anchor.rect;
    const gap = anchor.bar ? BAR_GAP : GAP;
    let top = r.bottom + gap;
    if (top + height > window.innerHeight - 4) top = Math.max(4, r.top - height - gap);
    const centred = r.left + r.width / 2 - width / 2;
    // Keep lets a toolbar tip touch the left edge (a rail disc's does) and
    // keeps 4px off the right one; the bar's keep 8px off both, on whole pixels.
    const left = anchor.bar
      ? Math.round(Math.max(BAR_EDGE, Math.min(centred, window.innerWidth - width - BAR_EDGE)))
      : Math.max(0, Math.min(centred, window.innerWidth - width - 4));
    setPos({ top, left });
  }, [anchor]);

  if (!anchor) return null;

  return createPortal(
    <div
      ref={popupRef}
      role="presentation"
      aria-hidden
      data-testid="tooltip"
      data-tooltip-kind={anchor.bar ? 'bar' : undefined}
      className={`pointer-events-none fixed z-[100] max-w-72 rounded bg-(--k-tooltip-bg) px-2 py-1 font-sans text-(--k-tooltip-text) text-[12px] leading-4 transition-opacity duration-75 ${
        anchor.bar ? 'font-medium tracking-[0.8px]' : 'tracking-[0.3px]'
      }`}
      // Placed by left/top rather than a transform: a fractional translate
      // would put the bubble on a layer of its own, and Keep's is not.
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, opacity: pos ? 1 : 0 }}
    >
      {anchor.label}
    </div>,
    document.body,
  );
}
