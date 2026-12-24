import type { NoteBackground, NoteColor } from '@openkeep/shared';
import { NOTE_BACKGROUNDS, NOTE_COLORS } from '@openkeep/shared';
import { type CSSProperties, type KeyboardEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import colorResetSvg from '../../assets/icons/format-color-reset.svg?raw';
import imageNotSupportedSvg from '../../assets/icons/image-not-supported.svg?raw';
import { Icon } from '../Icon.js';
import { NoteBackgroundThumb } from './NoteBackground.js';

interface ColorPickerProps {
  color: NoteColor;
  background: NoteBackground;
  onColor: (c: NoteColor) => void;
  onBackground: (b: NoteBackground) => void;
}

/**
 * The check Keep pins to the chosen swatch: a 16px purple disc hung off the
 * swatch's top-right corner (6px out for colours and the plain background,
 * 4px for the pictures).
 */
function SelectedBadge({ offset }: { offset: 4 | 6 }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute top-0 right-0 z-[3] flex h-4 w-4 items-center justify-center rounded-full bg-(--k-palette-selected) text-white ${
        offset === 6 ? 'translate-x-[6px] -translate-y-[6px]' : 'translate-x-1 -translate-y-1'
      }`}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
        <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z" />
      </svg>
    </span>
  );
}

const SWATCH = '[role=radio]';

/**
 * The arrows walk a row of the palette in a ring and go from one row to the
 * other, as on Keep. They only move the focus: Enter or Space chooses.
 */
function walkSwatches(e: KeyboardEvent<HTMLElement>) {
  const row = e.currentTarget;
  const swatches = [...row.querySelectorAll<HTMLElement>(SWATCH)];
  const at = swatches.indexOf(e.target as HTMLElement);
  let next: HTMLElement | null | undefined;
  if (e.key === 'ArrowRight') next = swatches[(at + 1) % swatches.length];
  if (e.key === 'ArrowLeft') next = swatches.at(at - 1);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const other = row.nextElementSibling ?? row.previousElementSibling;
    next = other?.querySelector<HTMLElement>(`${SWATCH}[tabindex="0"]`);
  }
  if (!next) return;
  e.preventDefault();
  next.focus();
}

/**
 * Keep's palette: twelve 32px colours over a row of ten 40px backgrounds,
 * measured off keep.google.com (452px wide, 8/9/3px row padding, 2px swatch
 * margins, a #dadce0 rule between the rows). Each row is one Tab stop: the
 * chosen swatch, or the last one the focus was on (MATRIX PAL-07).
 */
export function ColorPicker({ color, background, onColor, onBackground }: ColorPickerProps) {
  const { t } = useTranslation('notes');
  const [colorStop, setColorStop] = useState(color);
  const [backgroundStop, setBackgroundStop] = useState(background);

  return (
    <div className="flex flex-col">
      <div
        role="radiogroup"
        aria-label={t('colorGroup')}
        onKeyDown={walkSwatches}
        className="flex whitespace-nowrap rounded-t-[10px] border border-transparent px-[9px] pt-2 pb-[3px]"
      >
        {NOTE_COLORS.map((c) => {
          const selected = c === color;
          return (
            // biome-ignore lint/a11y/useSemanticElements: ARIA radio-button pattern (visual swatch, instant apply)
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={t(`color_${c}`)}
              data-tooltip={t(`color_${c}`)}
              tabIndex={c === colorStop ? 0 : -1}
              onFocus={() => setColorStop(c)}
              onClick={() => onColor(c)}
              className="k-swatch relative m-[2px] inline-flex h-8 w-8 flex-none items-center justify-center rounded-full"
              style={
                {
                  '--swatch':
                    c === 'default' ? 'var(--k-palette-default-border)' : `var(--note-${c})`,
                  backgroundColor: `var(--note-${c})`,
                } as CSSProperties
              }
            >
              {c === 'default' && (
                // Keep rounds the drawing's own box too, which trims its corners.
                <Icon
                  svg={colorResetSvg}
                  size={17}
                  className="overflow-hidden rounded-full text-(--k-palette-reset-icon)"
                />
              )}
              {selected && <SelectedBadge offset={6} />}
            </button>
          );
        })}
      </div>
      <div
        role="radiogroup"
        aria-label={t('backgroundGroup')}
        onKeyDown={walkSwatches}
        className="flex max-w-[452px] overflow-hidden rounded-b-[10px] border border-transparent border-t-(--k-palette-divider)"
      >
        <div className="flex flex-[0_0_100%] justify-center py-[5px]">
          {NOTE_BACKGROUNDS.map((b) => {
            const selected = b === background;
            return (
              // biome-ignore lint/a11y/useSemanticElements: ARIA radio-button pattern (visual swatch, instant apply)
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={t(`background_${b}`)}
                data-tooltip={t(`background_${b}`)}
                tabIndex={b === backgroundStop ? 0 : -1}
                onFocus={() => setBackgroundStop(b)}
                onClick={() => onBackground(b)}
                className={`k-bg-option relative m-[2px] flex h-10 w-10 flex-none items-center justify-center rounded-full ${
                  b === 'none' ? 'k-bg-none' : ''
                }`}
              >
                {b === 'none' ? (
                  <Icon
                    svg={imageNotSupportedSvg}
                    size={24}
                    className="text-(--k-palette-no-image-icon)"
                  />
                ) : (
                  <>
                    <NoteBackgroundThumb background={b} />
                    <span
                      aria-hidden="true"
                      className="k-bg-ring pointer-events-none absolute inset-0 z-[2] rounded-full border-2 border-transparent"
                    />
                  </>
                )}
                {selected && <SelectedBadge offset={b === 'none' ? 6 : 4} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
