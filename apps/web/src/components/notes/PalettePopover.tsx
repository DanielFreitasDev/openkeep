import { Popover } from '@base-ui/react/popover';
import type { NoteBackground, NoteColor } from '@openkeep/shared';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import paletteSvg from '../../assets/icons/palette.svg?raw';
import { Icon } from '../Icon.js';
import { LockedIconButton } from '../IconButton.js';
import { ColorPicker } from './ColorPicker.js';

interface PalettePopoverProps {
  color: NoteColor;
  background: NoteBackground;
  onColor: (c: NoteColor) => void;
  onBackground: (b: NoteBackground) => void;
  triggerClassName: string;
  triggerStyle?: CSSProperties;
  /** Marks the popup as the composer's, so a click in it keeps the composer open. */
  inComposer?: boolean;
  /** Glyph size: 18 on cards and in the editor, 24 in the selection bar. */
  iconSize?: number;
  /**
   * Where the popup hangs. Cards: its left edge 110px left of the button's,
   * 5px over its foot. The open note: its left edge 15px right of the
   * button's, 4px over its foot (measured: 494,362.88 under a button at
   * 479,332.88). The selection bar: its right edge at the button's centre.
   */
  placement?: 'card' | 'editor' | 'bar';
  /** Another glyph for the button (Keep's filled one over a shared card's band). */
  triggerSvg?: string;
}

/** The palette button as Keep shows it offline: dimmed, opening nothing (MATRIX OFF-05). */
export function LockedPaletteButton({ className }: { className?: string }) {
  const { t } = useTranslation('notes');
  return <LockedIconButton svg={paletteSvg} label={t('backgroundOptions')} className={className} />;
}

/**
 * The palette button and the popup it opens, as keep.google.com places it:
 * 110px left of the button and 5px over its foot, slid back inside the
 * window rather than flipped, fading in over 218ms and gone at once on close.
 */
export function PalettePopover({
  color,
  background,
  onColor,
  onBackground,
  triggerClassName,
  triggerStyle,
  inComposer,
  iconSize = 18,
  placement = 'card',
  triggerSvg = paletteSvg,
}: PalettePopoverProps) {
  const { t } = useTranslation('notes');
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={t('backgroundOptions')}
        data-tooltip={t('backgroundOptions')}
        className={triggerClassName}
        style={triggerStyle}
      >
        <Icon svg={triggerSvg} size={iconSize} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="z-50"
          side="bottom"
          align={placement === 'bar' ? 'end' : 'start'}
          sideOffset={placement === 'editor' ? -4 : -5}
          alignOffset={placement === 'bar' ? 22 : placement === 'editor' ? 15 : -110}
          collisionPadding={0}
          collisionAvoidance={{ side: 'shift', align: 'shift' }}
        >
          <Popover.Popup
            data-composer-popover={inComposer ? '' : undefined}
            aria-label={t('paletteLabel')}
            // The selection bar's button ends on a half pixel, which Base UI
            // rounds and Keep does not.
            className={`overflow-hidden rounded-[10px] bg-(--k-menu-bg) shadow-(--k-menu-shadow) outline-none transition-opacity duration-[218ms] ease-linear data-[starting-style]:opacity-0 ${placement === 'bar' ? '-mt-[0.5px]' : ''}`}
          >
            <ColorPicker
              color={color}
              background={background}
              onColor={onColor}
              onBackground={onBackground}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
