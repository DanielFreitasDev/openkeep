import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import type { DrawingBackground } from '@openkeep/shared';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import arrowDropDownSvg from '../../assets/icons/arrow-drop-down.svg?raw';
import expandMoreSvg from '../../assets/icons/expand-more.svg?raw';
import moreSvg from '../../assets/icons/more-vert-24.svg?raw';
import {
  DRAWING_COLORS,
  DRAWING_SIZE_NAMES,
  DRAWING_SIZES,
  DRAWING_WHITE,
  inkGlyphOpacity,
} from '../../lib/drawing.js';
import { Icon } from '../Icon.js';

/**
 * The drawing screen's chrome, measured on keep.google.com (1440×900): a 56px
 * white bar of 40px buttons 16px apart; a tool is a main button plus a 18px
 * caret that opens its menu, and the pointer over either boxes both in a
 * hairline and brings the glyph to full strength. An open menu does not: only
 * the pointer does. Keep names these buttons to assistive technology alone, so
 * the tooltips are one of our extras (`tips`). The glyphs are Keep's: classic
 * Material Icons (Apache 2.0) for the commands, and for the ink tools two-tone
 * Material Symbols (Apache 2.0) or plain shapes of our own in Keep's scheme,
 * since Keep's own ink art is not ours to copy.
 */

/**
 * An ink tool's glyph, faded as a whole the way Keep fades it: all #424242 at
 * rest; once picked, or under the pointer, its cap takes `cap` (the tool's ink;
 * Keep's blue for the selection arrow and the eraser's edge).
 */
export function InkGlyph({
  svg,
  cap = '#4285f4',
  selected,
}: {
  svg: string;
  cap?: string;
  selected: boolean;
}) {
  return (
    <Icon
      svg={svg}
      size={24}
      style={{
        '--ink': cap,
        // White ink would vanish into the white bar: Keep outlines that cap.
        '--ink-cap-line': cap.toUpperCase() === DRAWING_WHITE ? '#424242' : 'transparent',
        '--glyph-opacity': `${inkGlyphOpacity(selected)}`,
        '--glyph-opacity-hover': `${inkGlyphOpacity(true)}`,
      }}
      className={`opacity-(--glyph-opacity) group-hover:opacity-(--glyph-opacity-hover) group-hover:[--ink-cap:var(--ink)] ${
        selected ? '[--ink-cap:var(--ink)]' : '[--ink-cap:#424242]'
      }`}
    />
  );
}

/**
 * A 40×39 button with its 24px glyph 9px from the top, as Keep sets them. The
 * pointer draws a hairline round it and darkens the glyph from 54% to 87%.
 */
export const BUTTON =
  'group inline-flex h-[39px] w-10 flex-none items-start justify-center pt-[9px] text-[#757575] cursor-pointer hover:text-[#212121] hover:shadow-[inset_0_0_0_1px_#e5e5e5] focus:shadow-[inset_0_0_0_1px_#e5e5e5] focus-visible:outline-2 focus-visible:outline-(--primary) disabled:cursor-not-allowed disabled:text-[#dbdbdb] disabled:hover:shadow-none';
/** The same button as half of a tool: it lights up with its caret. */
const MAIN_BUTTON = `${BUTTON} group-hover:text-[#212121] group-hover:shadow-[inset_0_0_0_1px_#e5e5e5]`;
/** Either half of a tool that is off: Keep fades it to 26%, and the pointer changes nothing. */
const OFF = 'inline-flex flex-none cursor-not-allowed items-start justify-center opacity-[.26]';

/** The colour and size selector: a white sheet in both themes, like the bar and the paper. */
const PALETTE_POPUP =
  'rounded-[2px] bg-white text-[#202124] shadow-[0_2px_2px_0_rgb(0_0_0/0.14),0_3px_1px_-2px_rgb(0_0_0/0.2),0_1px_5px_0_rgb(0_0_0/0.12)] outline-none';
/**
 * The eraser, grid and ⋮ menus are Keep's ordinary menus (radius 4, their own
 * shadow, Google Sans 14/20), so they turn dark with Keep's dark theme.
 */
const MENU_POPUP = 'rounded-[4px] bg-(--k-menu-bg) shadow-(--k-menu-shadow) outline-none';
const MENU_ITEM =
  'flex h-8 cursor-default select-none items-center whitespace-nowrap pr-[11px] pl-[18px] font-display text-(--k-menu-text) text-sm leading-5 tracking-[0.2px] outline-none data-[highlighted]:bg-(--k-menu-hover)';

/** Both halves of a tool; `setAnchor` hands over the element its panel hangs from. */
function Group({
  setAnchor,
  off = false,
  children,
}: {
  setAnchor: (el: HTMLElement | null) => void;
  off?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`flex-none ${off ? '' : 'group'}`}>
      <div ref={setAnchor} className="flex h-[39px] w-[58px]">
        {children}
      </div>
    </div>
  );
}

/** The caret: Keep's 18px arrow 12px from the top, boxed with its button (which draws the divider). */
const ARROW =
  'inline-flex h-full w-[18px] flex-none cursor-pointer items-start justify-center pt-3 focus:shadow-[inset_-1px_0_0_#e5e5e5,inset_0_1px_0_#e5e5e5,inset_0_-1px_0_#e5e5e5] focus-visible:outline-2 focus-visible:outline-(--primary) group-hover:text-[#212121] group-hover:shadow-[inset_-1px_0_0_#e5e5e5,inset_0_1px_0_#e5e5e5,inset_0_-1px_0_#e5e5e5]';

/**
 * A press of the group's own main button is that button's to answer: Base UI
 * would close the panel under it (first as an outside press, then because the
 * focus left for the button) and the click would open it again.
 */
function useOwnPress(anchor: HTMLElement | null, onOpenChange: (open: boolean) => void) {
  const pressing = useRef(false);
  return {
    onPointerDown: (): void => {
      pressing.current = true;
      const release = () => {
        pressing.current = false;
        window.removeEventListener('pointerup', release);
        window.removeEventListener('pointercancel', release);
      };
      window.addEventListener('pointerup', release);
      window.addEventListener('pointercancel', release);
    },
    onOpenChange: (
      open: boolean,
      details: { reason: string; event: Event; cancel: () => void },
    ): void => {
      const own =
        details.reason === 'outside-press'
          ? anchor?.contains(details.event.target as Node)
          : details.reason === 'focus-out' && pressing.current;
      if (!open && own) details.cancel();
      else onOpenChange(open);
    },
  };
}

/** Main button + caret that opens a Base UI popover (the colour and size panel). */
export function PaletteGroup({
  label,
  openLabel,
  svg,
  selected,
  off,
  ink,
  tips,
  open,
  onSelect,
  onOpenChange,
  children,
}: {
  label: string;
  openLabel: string;
  svg: string;
  selected: boolean;
  /** No more ink fits on the page. */
  off: boolean;
  /** The ink colour the glyph takes once the tool is picked. */
  ink: string;
  tips: boolean;
  open: boolean;
  onSelect: () => void;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const press = useOwnPress(anchor, onOpenChange);
  return (
    <Popover.Root open={open && !off} onOpenChange={press.onOpenChange}>
      <Group setAnchor={setAnchor} off={off}>
        <button
          type="button"
          aria-label={label}
          aria-pressed={selected}
          data-tooltip={tips ? label : undefined}
          disabled={off}
          onPointerDown={press.onPointerDown}
          onClick={onSelect}
          className={off ? `h-[39px] w-10 pt-[9px] ${OFF}` : MAIN_BUTTON}
        >
          <InkGlyph svg={svg} cap={ink} selected={selected} />
        </button>
        <Popover.Trigger
          aria-label={openLabel}
          data-tooltip={tips ? openLabel : undefined}
          disabled={off}
          className={
            off
              ? `h-full w-[18px] pt-3 text-[#757575] ${OFF}`
              : `${ARROW} ${selected ? 'text-[#212121]' : 'text-[#757575]'}`
          }
        >
          <Icon svg={arrowDropDownSvg} size={18} />
        </Popover.Trigger>
      </Group>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="center"
          alignOffset={13}
          // The 39px buttons end at y=47, a pixel lower than before: same place.
          sideOffset={3}
          className="z-[80]"
        >
          <Popover.Popup aria-label={openLabel} className={PALETTE_POPUP}>
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Keep centres a tool's menu under its group with the menu's whole-pixel width
 * and leaves the result unrounded, so it lands on half pixels (pt-BR grid menu,
 * 383.42px wide: 257.5). Base UI centres the exact width and rounds to a device
 * pixel (257, docs/learning/gotcha-base-ui-rounds-popup-position.md). The nudge
 * is the difference of the two, so it holds wherever the positioner puts the
 * popup next. It is laid out (`left`), not a transform: Chrome then snaps the
 * sheet and its glyphs to whole pixels, as it does Keep's, instead of blurring
 * them across two.
 */
function useHalfPixelCentre(anchor: HTMLElement | null) {
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el || !anchor) return;
      const nudge = () => {
        const a = anchor.getBoundingClientRect();
        const centre = a.x + a.width / 2;
        // The layout width: the opening scale must not count.
        const width = Number.parseFloat(getComputedStyle(el).width);
        const dpr = window.devicePixelRatio || 1;
        const placed = Math.round((centre - width / 2) * dpr) / dpr;
        el.style.left = `${centre - el.offsetWidth / 2 - placed}px`;
      };
      nudge();
      const observer = new ResizeObserver(nudge);
      observer.observe(el);
      return () => observer.disconnect();
    },
    [anchor],
  );
}

/** Main button + caret that opens a menu (the eraser's, the grid's). */
export function MenuGroup({
  label,
  openLabel,
  svg,
  selected,
  open,
  onMain,
  onOpenChange,
  tips,
  children,
}: {
  label: string;
  openLabel: string;
  svg: string;
  tips: boolean;
  /** Tools show a pressed state; the grid button is only a door to its menu. */
  selected: boolean | null;
  open: boolean;
  onMain: () => void;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const centre = useHalfPixelCentre(anchor);
  const press = useOwnPress(anchor, onOpenChange);
  const tool = selected !== null;
  return (
    <Menu.Root open={open} onOpenChange={press.onOpenChange} modal={false}>
      <Group setAnchor={setAnchor}>
        <button
          type="button"
          aria-label={label}
          aria-pressed={tool ? selected : undefined}
          aria-haspopup={tool ? undefined : 'menu'}
          aria-expanded={tool ? undefined : open}
          data-tooltip={tips ? label : undefined}
          onPointerDown={press.onPointerDown}
          onClick={onMain}
          className={MAIN_BUTTON}
        >
          {tool ? <InkGlyph svg={svg} selected={selected} /> : <Icon svg={svg} size={24} />}
        </button>
        <Menu.Trigger
          aria-label={openLabel}
          data-tooltip={tips ? openLabel : undefined}
          className={`${ARROW} ${selected ? 'text-[#212121]' : 'text-[#757575]'}`}
        >
          <Icon svg={arrowDropDownSvg} size={18} />
        </Menu.Trigger>
      </Group>
      <Menu.Portal>
        <Menu.Positioner anchor={anchor} align="center" sideOffset={0} className="z-[80]">
          <Menu.Popup ref={centre} className={`relative py-1.5 ${MENU_POPUP}`}>
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function TextMenuItem({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Menu.Item className={MENU_ITEM} onClick={onClick}>
      {children}
    </Menu.Item>
  );
}

/** A lone ⋮ button with its menu hanging from the right edge. */
export function MoreMenu({
  label,
  tips,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  tips: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Menu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Menu.Trigger aria-label={label} data-tooltip={tips ? label : undefined} className={BUTTON}>
        <Icon svg={moreSvg} size={24} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={0} className="z-[80]">
          <Menu.Popup className={`py-1.5 ${MENU_POPUP}`}>{children}</Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/**
 * The four paper options as Keep draws them (measured on keep.google.com): a
 * white disc of radius 23.5 ringed in black at 54% (Keep's blue #4081f5 when
 * picked), ruled at 12.33 / 24 / 35.67 or dotted on that grid (r 1.08), and
 * the picked one badged with Material's check_circle (Apache 2.0) in its
 * top-left corner, white behind the tick.
 */
const PAPER_INK = 'rgba(0, 0, 0, 0.54)';
const PAPER_PICKED = '#4081f5';
const RULES: [number, number, number, number][] = [
  [3.56, 12.33, 44.44, 12.33],
  [0, 24, 48, 24],
  [3.56, 35.67, 44.44, 35.67],
];
const COLUMNS: [number, number, number, number][] = [
  [12.33, 3.41, 12.33, 44.59],
  [24, 0, 24, 48],
  [35.67, 3.41, 35.67, 44.59],
];
function PaperGlyph({ id, selected }: { id: DrawingBackground; selected: boolean }) {
  const lines = id === 'squares' ? [...COLUMNS, ...RULES] : id === 'rules' ? RULES : [];
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
      <circle
        cx="24"
        cy="24"
        r="23.5"
        fill="#ffffff"
        stroke={selected ? PAPER_PICKED : PAPER_INK}
        strokeWidth="1"
      />
      {lines.map(([x1, y1, x2, y2]) => (
        <line
          key={`${x1}-${y1}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={PAPER_INK}
          strokeWidth="1"
        />
      ))}
      {id === 'dots' &&
        [11.37, 24, 36.63].flatMap((x) =>
          [11.49, 24, 36.51].map((y) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.08" fill={PAPER_INK} />
          )),
        )}
      {selected && (
        <g>
          <circle cx="8" cy="8" r="6.33" fill="#ffffff" />
          <path
            transform="translate(-1.6 -1.6) scale(0.8)"
            fill={PAPER_PICKED}
            d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"
          />
        </g>
      )}
    </svg>
  );
}

const GRID_IDS: DrawingBackground[] = ['squares', 'dots', 'rules', 'none'];

/** The grid menu: four radio items, 78×98 each, picture over label. */
export function GridItems({
  value,
  onChange,
}: {
  value: DrawingBackground;
  onChange: (value: DrawingBackground) => void;
}) {
  const { t } = useTranslation('drawing');
  return (
    <Menu.RadioGroup
      value={value}
      onValueChange={(v) => onChange(v as DrawingBackground)}
      // Keep's box model (measured, pt-BR and EN): items at least 78px wide,
      // 15px of padding round a 13px Roboto label, 5px apart either side —
      // so a long label ("Quadrados") widens its item and the menu with it.
      className="flex px-1"
    >
      {GRID_IDS.map((id) => (
        <Menu.RadioItem
          key={id}
          value={id}
          className="relative mx-[5px] flex h-[98px] min-w-[78px] cursor-default select-none flex-col items-center gap-[15px] px-[15px] pt-[10px] text-[13px] leading-[normal] outline-none data-[highlighted]:bg-(--k-menu-hover) max-[400px]:mx-0"
        >
          <PaperGlyph id={id} selected={value === id} />
          <span
            className={
              value === id
                ? 'font-medium text-[#202124] dark:text-[#e8eaed]'
                : 'text-[#202124] dark:text-[#e8eaed]'
            }
          >
            {t(`grid_${id}`)}
          </span>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );
}

function chunk<T>(list: readonly T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += size) rows.push(list.slice(i, i + size) as T[]);
  return rows;
}

/**
 * Keep's colour and size selector: 28 named colours in four rows, the last
 * three folded behind a chevron, over eight dots. A colour swells under the
 * pointer (1.3) and once picked (1.6); a size is ringed, faintly under the
 * pointer and in black once picked.
 */
export function PalettePanel({
  color,
  sizeIndex,
  onColor,
  onSize,
}: {
  color: string;
  sizeIndex: number;
  onColor: (c: string) => void;
  onSize: (i: number) => void;
}) {
  const { t } = useTranslation('drawing');
  const [expanded, setExpanded] = useState(
    () => (DRAWING_COLORS as readonly string[]).indexOf(color) >= 7,
  );
  const rows = chunk(DRAWING_COLORS, 7);
  const cell =
    'group/cell flex h-full w-[42px] flex-none items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary)';
  return (
    <div className="px-1">
      <div
        className={`overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none ${
          expanded ? 'h-[200px]' : 'h-[50px]'
        }`}
      >
        {rows.map((row, ri) => (
          <div key={row[0]} className={`flex h-[50px] ${ri > 0 && !expanded ? 'invisible' : ''}`}>
            {row.map((c, i) => (
              <button
                key={c}
                type="button"
                aria-label={t(`color_${ri * 7 + i}`)}
                aria-pressed={color === c}
                onClick={() => onColor(c)}
                className={cell}
              >
                <span
                  className={`block h-5 w-5 rounded-full border transition-all duration-300 motion-reduce:transition-none ${
                    c === DRAWING_WHITE ? 'border-[#bbbbbb]' : 'border-transparent'
                  } ${color === c ? 'scale-[1.6]' : 'group-hover/cell:scale-[1.3]'}`}
                  style={{ background: c }}
                />
              </button>
            ))}
            {ri === 0 && (
              <button
                type="button"
                // Keep's name for it stays "More colors" open or folded, untranslated.
                aria-label={t('moreColors')}
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
                className={cell}
              >
                <Icon
                  svg={expandMoreSvg}
                  size={20}
                  className={`relative top-px left-px text-black transition-transform duration-[400ms] motion-reduce:transition-none ${
                    expanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>
        ))}
      </div>
      <div
        className={`-mx-1 flex h-[51px] border-t px-1 ${
          expanded ? 'border-black/12' : 'border-transparent'
        }`}
      >
        {DRAWING_SIZES.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-label={`${t('size')} ${DRAWING_SIZE_NAMES[i]}`}
            aria-pressed={sizeIndex === i}
            onClick={() => onSize(i)}
            className={cell}
          >
            <span
              className={`flex h-[34px] w-[34px] items-center justify-center rounded-full border ${
                sizeIndex === i
                  ? 'border-black'
                  : 'border-transparent group-hover/cell:border-black/12'
              }`}
            >
              <span className="rounded-full bg-black" style={{ width: d, height: d }} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
