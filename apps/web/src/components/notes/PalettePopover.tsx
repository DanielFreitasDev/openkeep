import { Popover } from '@base-ui/react/popover';
import type { NoteBackground, NoteColor } from '@openkeep/shared';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import paletteSvg from '../../assets/icons/palette.svg?raw';
import { Icon } from '../Icon.js';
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
   * Where the popup hangs. Cards: its left edge 110px left of the button's.
   * The selection bar: its right edge at the button's centre.
   */
  placement?: 'card' | 'bar';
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
        <Icon svg={paletteSvg} size={iconSize} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="z-50"
          side="bottom"
          align={placement === 'bar' ? 'end' : 'start'}
          sideOffset={-5}
          alignOffset={placement === 'bar' ? 22 : -110}
          collisionPadding={0}
          collisionAvoidance={{ side: 'shift', align: 'shift' }}
        >
          <Popover.Popup
            data-composer-popover={inComposer ? '' : undefined}
            aria-label={t('paletteLabel')}
            className="overflow-hidden rounded-[10px] bg-(--k-menu-bg) shadow-(--k-menu-shadow) outline-none transition-opacity duration-[218ms] ease-linear data-[starting-style]:opacity-0"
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
