import { useMemo } from 'react';

interface IconProps {
  /** Raw SVG markup from a @material-symbols/svg-700 `?raw` import. */
  svg: string;
  /** Accessible name; omit ONLY when the parent control is already labeled. */
  label?: string;
  /** Pixel size (width = height). */
  size?: number;
  className?: string;
  /** Extra inline style (opacity, custom properties an SVG reads). */
  style?: React.CSSProperties & Record<`--${string}`, string>;
}

/**
 * Material Symbol rendered inline so it inherits `currentColor`.
 * Enforces explicit a11y: either a label or decorative (aria-hidden).
 */
export function Icon({ svg, label, size = 24, className, style }: IconProps) {
  // The same object while the drawing is the same: React writes the markup again
  // for a new one, and an icon is rendered with every change around it.
  const drawing = useMemo(() => ({ __html: svg }), [svg]);
  const a11y = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const);
  return (
    <span
      className={`msym ${className ?? ''}`}
      style={{ ...style, width: size, height: size }}
      {...a11y}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static build-time SVG assets
      dangerouslySetInnerHTML={drawing}
    />
  );
}
