import { Popover } from '@base-ui/react/popover';
import type { NoteBackground, NoteColor } from '@openkeep/shared';
import { type CSSProperties, useCallback, useRef } from 'react';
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
   * Where the popup hangs. A note's toolbar, wherever the note is: centred
   * under it, 5px over its foot (measured on a grid card, a list card, the
   * composer and the open note). The selection bar: its right edge at the
   * button's centre.
   */
  placement?: 'note' | 'bar';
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
 * slid back inside the window rather than flipped, fading in over 218ms and
 * gone at once on close.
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
  placement = 'note',
  triggerSvg = paletteSvg,
}: PalettePopoverProps) {
  const { t } = useTranslation('notes');
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** The toolbar the button is in; the selection bar's is the button itself. */
  const anchor = useCallback(
    () => buttonRef.current?.closest('[data-note-toolbar]') ?? buttonRef.current,
    [],
  );
  // Base UI puts a popup on a whole pixel; Keep leaves it on its toolbar's own
  // fraction of one, and the drawing in the first circle lands by that.
  const onItsFraction = useCallback(
    (popup: HTMLElement | null) => {
      const foot = anchor()?.getBoundingClientRect().bottom;
      if (popup && foot !== undefined) popup.style.marginTop = `${foot - Math.round(foot)}px`;
    },
    [anchor],
  );
  return (
    <Popover.Root>
      <Popover.Trigger
        ref={buttonRef}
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
          anchor={anchor}
          side="bottom"
          align={placement === 'bar' ? 'end' : 'center'}
          sideOffset={-5}
          alignOffset={placement === 'bar' ? 22 : 0}
          collisionPadding={0}
          collisionAvoidance={{ side: 'shift', align: 'shift' }}
        >
          <Popover.Popup
            ref={onItsFraction}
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
