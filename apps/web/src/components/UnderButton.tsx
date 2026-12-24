import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import { type ReactNode, type RefObject, useRef } from 'react';

/** Nothing goes above its button as far as over the header. */
const HEADER = 64;
/** Keep reckons the reminder box without its 1px borders, which may stick out of the window. */
const REMINDER_BORDERS = 2;

type Kind = 'menu' | 'reminder';
interface Size {
  width: number;
  height: number;
}

/**
 * Where Keep opens what a note's button drops, from the button's bottom left
 * corner (measured on keep.google.com, 2026-12-23): under the button, from its
 * left edge, or from its right edge when the window ends too soon. With no
 * room below, a menu or the label panel goes above the button when it stays
 * clear of the header; the reminder box never does. What fits nowhere is moved
 * until it fits, over the button.
 */
export function placeUnder(button: DOMRect, box: Size, view: Size, kind: Kind) {
  const width = kind === 'reminder' ? box.width - REMINDER_BORDERS : box.width;
  let x = 0;
  if (button.left + width > view.width) {
    x =
      button.right >= width ? button.width - width : Math.max(view.width - width, 0) - button.left;
  }
  let y = 0;
  if (button.bottom + box.height > view.height) {
    y =
      kind === 'menu' && button.top - box.height >= HEADER
        ? -button.height - box.height
        : Math.max(view.height - box.height, 0) - button.bottom;
  }
  return { x, y };
}

/**
 * The positioner's props. The place is found as it opens and kept while it is
 * open: a panel that shrinks or grows as one types stays where it is, as
 * Keep's. One that no longer fits (its labels came late) goes up until it does.
 */
function useUnderButton(button: RefObject<HTMLElement | null>, kind: Kind) {
  const place = useRef<{ x: number; y: number; height: number } | null>(null);
  const placeOf = (box: Size) => {
    if (button.current && (!place.current || box.height > place.current.height)) {
      const at = button.current.getBoundingClientRect();
      const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
      const { x, y } = place.current ?? placeUnder(at, box, view, kind);
      const lowest = Math.max(view.height - box.height, 0) - at.bottom;
      place.current = { x, y: Math.min(y, lowest), height: box.height };
    }
    return place.current ?? { x: 0, y: 0 };
  };
  return {
    anchor: button,
    align: 'start',
    alignOffset: ({ positioner }: { positioner: Size }) => placeOf(positioner).x,
    sideOffset: ({ positioner }: { positioner: Size }) => placeOf(positioner).y,
    // The place is final. Base UI's own shift would also pull the box back
    // until it touches its button, taking the top of a panel that shrinks along.
    collisionAvoidance: { side: 'none', align: 'none' },
  } as const;
}

/** A menu's positioner. */
export function MenuUnderButton({
  button,
  children,
}: {
  button: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <Menu.Positioner className="z-50" {...useUnderButton(button, 'menu')}>
      {children}
    </Menu.Positioner>
  );
}

/** The positioner of the label panel and of the reminder box. */
export function PanelUnderButton({
  button,
  kind,
  children,
}: {
  button: RefObject<HTMLElement | null>;
  kind: Kind;
  children: ReactNode;
}) {
  return (
    <Popover.Positioner className="z-50" {...useUnderButton(button, kind)}>
      {children}
    </Popover.Positioner>
  );
}
