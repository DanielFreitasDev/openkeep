import { forwardRef } from 'react';
import { Icon } from './Icon.js';

/**
 * Shared classes for Keep-style round hover icon buttons. Also used to style
 * Base UI Trigger elements directly (their `render` prop does not compose
 * reliably with Popover in @base-ui/react 1.6 — use plain Triggers instead).
 */
export const iconButtonClass =
  'inline-flex flex-none items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary) disabled:opacity-40';

/**
 * Keep's top-bar actions (refresh, view, settings): a black glyph at 54%
 * opacity that firms up to 87% over a grey disc on hover. The keyboard only
 * draws a hairline round it: the disc and the darker glyph belong to the
 * pointer. An open menu leaves its button as it rests (measured on
 * keep.google.com: the gear and the card's "More" keep 54%/71% and no disc
 * once the pointer leaves them). Replaces `iconButtonClass` rather than
 * layering on it.
 */
export const headerButtonClass =
  'inline-flex flex-none items-center justify-center rounded-full border border-transparent text-(--k-header-icon) opacity-54 outline-none transition-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint) disabled:opacity-40';

/**
 * Keep's note-card actions: 34px discs, 3px apart, an 18px black glyph at 71%
 * that firms up over the same grey disc as the header on hover.
 */
export const cardButtonClass =
  'inline-flex flex-none items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-71 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame) disabled:pointer-events-none disabled:opacity-25';

/**
 * How far apart the buttons of a note's toolbar stand: 50px from one to the
 * next, 40px below 600px. (Cards in the grid keep to 40px at any width.)
 */
export const toolbarGapClass = 'mx-2 compact:mx-[3px]';

/**
 * A Keep toolbar button while the page is offline (MATRIX OFF-03, OFF-05,
 * OFF-08): the glyph at 25%, a not-allowed cursor, no hover disc, out of the
 * Tab order and `aria-disabled`, its tooltip still shown (keep.google.com,
 * 2026-12-19). It stands in for whatever the button is online — a plain
 * button, a popover or a menu trigger — so a dimmed one never opens anything.
 * `glyphClass` carries the online button's glyph colour (the composer's
 * buttons are the header's).
 */
export function LockedIconButton({
  svg,
  label,
  size = 34,
  iconSize = 18,
  glyphClass = 'text-(--k-glyph)',
  className = '',
}: {
  svg: string;
  label: string;
  size?: number;
  iconSize?: number;
  glyphClass?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-disabled="true"
      tabIndex={-1}
      aria-label={label}
      data-tooltip={label}
      data-offline-locked=""
      className={`inline-flex flex-none cursor-not-allowed items-center justify-center rounded-full border border-transparent opacity-25 outline-none ${glyphClass} ${className}`}
      style={{ width: size, height: size }}
    >
      <Icon svg={svg} size={iconSize} />
    </button>
  );
}

interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  svg: string;
  label: string;
  size?: number;
  iconSize?: number;
  /** Use `className` as the whole style (e.g. `headerButtonClass`) instead of adding to the default. */
  bare?: boolean;
}

/** Keep-style round hover icon button. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { svg, label, size = 48, iconSize = 24, className, bare, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      data-tooltip={label}
      className={bare ? className : `${iconButtonClass} ${className ?? ''}`}
      style={{ width: size, height: size }}
      {...rest}
    >
      <Icon svg={svg} size={iconSize} />
    </button>
  );
});
