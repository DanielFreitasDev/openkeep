import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import arrowDropDownSvg from '@material-symbols/svg-700/outlined/arrow_drop_down.svg?raw';
import expandMoreSvg from '@material-symbols/svg-700/outlined/keyboard_arrow_down.svg?raw';
import expandLessSvg from '@material-symbols/svg-700/outlined/keyboard_arrow_up.svg?raw';
import moreSvg from '@material-symbols/svg-700/outlined/more_vert.svg?raw';
import type { DrawingBackground } from '@openkeep/shared';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DRAWING_COLORS, DRAWING_SIZES, glyphColor } from '../../lib/drawing.js';
import { Icon } from '../Icon.js';

/**
 * The drawing screen's chrome, measured on keep.google.com (1440×900): a 56px
 * white bar of 40px buttons 16px apart; a tool is a main button plus a 18px
 * caret that opens its menu, boxed in a hairline while that menu is open;
 * panels are flat white sheets with a small radius.
 */

export const BUTTON =
  'inline-flex h-[38px] w-10 flex-none items-center justify-center rounded-[2px] [&>.msym]:translate-y-0.5 text-[#757575] outline-none hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-(--primary) disabled:text-[#dbdbdb] disabled:hover:bg-transparent';

const POPUP =
  'rounded-[2px] bg-white text-[#202124] shadow-(--elevation-3) outline-none [font-family:Roboto,Arial,sans-serif]';
const MENU_ITEM =
  'flex h-8 cursor-default select-none items-center whitespace-nowrap px-[18px] text-sm outline-none data-[highlighted]:bg-black/5';

interface GroupFrame {
  open: boolean;
  /** The element the panel hangs from, once mounted. */
  setAnchor: (el: HTMLElement | null) => void;
}

function Group({
  open,
  setAnchor,
  children,
}: GroupFrame & {
  children: ReactNode;
}) {
  return (
    <div
      ref={setAnchor}
      data-open={open || undefined}
      className="flex h-[38px] w-[58px] flex-none rounded-[2px] shadow-[inset_0_0_0_1px_transparent] data-[open]:shadow-[inset_0_0_0_1px_#e0e0e0]"
    >
      {children}
    </div>
  );
}

const ARROW =
  'inline-flex h-full w-[18px] flex-none items-center justify-center rounded-r-[2px] border-l border-transparent outline-none hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-(--primary) group-data-[open]:border-[#e0e0e0]';

/** Main button + caret that opens a Base UI popover (the colour and size panel). */
export function PaletteGroup({
  label,
  openLabel,
  svg,
  selected,
  ink,
  open,
  onSelect,
  onOpenChange,
  children,
}: {
  label: string;
  openLabel: string;
  svg: string;
  selected: boolean;
  /** The ink colour the glyph takes once the tool is picked. */
  ink: string;
  open: boolean;
  onSelect: () => void;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <div className="group flex-none">
        <Group open={open} setAnchor={setAnchor}>
          <button
            type="button"
            aria-label={label}
            aria-pressed={selected}
            data-tooltip={label}
            onClick={onSelect}
            className={`${BUTTON} w-10`}
            style={{ color: glyphColor(ink, selected) }}
          >
            <Icon svg={svg} size={24} />
          </button>
          <Popover.Trigger
            aria-label={openLabel}
            data-tooltip={openLabel}
            className={`${ARROW} ${selected ? 'text-[#212121]' : 'text-[#757575]'}`}
          >
            <Icon svg={arrowDropDownSvg} size={24} />
          </Popover.Trigger>
        </Group>
      </div>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="center"
          alignOffset={13}
          sideOffset={4}
          className="z-[80]"
        >
          <Popover.Popup className={POPUP}>{children}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Closing on a press of the group's own main button would reopen it a beat later. */
function keepOwnPress(anchor: HTMLElement | null, onOpenChange: (open: boolean) => void) {
  return (open: boolean, details: { reason: string; event: Event; cancel: () => void }): void => {
    if (
      !open &&
      details.reason === 'outside-press' &&
      anchor?.contains(details.event.target as Node)
    ) {
      details.cancel();
      return;
    }
    onOpenChange(open);
  };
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
  padded = true,
  children,
}: {
  label: string;
  openLabel: string;
  svg: string;
  /** Text menus pad their list; the grid's items bring their own room. */
  padded?: boolean;
  /** Tools show a pressed state; the grid button is only a door to its menu. */
  selected: boolean | null;
  open: boolean;
  onMain: () => void;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const tool = selected !== null;
  return (
    <Menu.Root open={open} onOpenChange={keepOwnPress(anchor, onOpenChange)} modal={false}>
      <div className="group flex-none">
        <Group open={open} setAnchor={setAnchor}>
          <button
            type="button"
            aria-label={label}
            aria-pressed={tool ? selected : undefined}
            aria-haspopup={tool ? undefined : 'menu'}
            aria-expanded={tool ? undefined : open}
            data-tooltip={label}
            onClick={onMain}
            className={BUTTON}
            style={{ color: tool ? glyphColor(null, selected) : '#757575' }}
          >
            <Icon svg={svg} size={24} />
          </button>
          <Menu.Trigger
            aria-label={openLabel}
            data-tooltip={openLabel}
            className={`${ARROW} ${selected ? 'text-[#212121]' : 'text-[#757575]'}`}
          >
            <Icon svg={arrowDropDownSvg} size={24} />
          </Menu.Trigger>
        </Group>
      </div>
      <Menu.Portal>
        <Menu.Positioner anchor={anchor} align="center" sideOffset={1} className="z-[80]">
          <Menu.Popup className={`${POPUP} ${padded ? 'py-1.5' : ''}`}>{children}</Menu.Popup>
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
  open,
  onOpenChange,
  children,
}: {
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Menu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <Menu.Trigger
        aria-label={label}
        data-tooltip={label}
        className={`${BUTTON} text-[#212121] data-[popup-open]:shadow-[inset_0_0_0_1px_#e0e0e0]`}
      >
        <Icon svg={moreSvg} size={24} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={1} className="z-[80]">
          <Menu.Popup className={`${POPUP} min-w-[177px] py-1.5`}>{children}</Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The four paper options, drawn as Keep draws them: a ringed disc with the ruling inside. */
function PaperGlyph({ id, selected }: { id: DrawingBackground; selected: boolean }) {
  const stroke = selected ? '#4285f4' : '#5f6368';
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true" fill="none">
      <defs>
        <clipPath id={`paper-${id}`}>
          <circle cx="24" cy="24" r="23" />
        </clipPath>
      </defs>
      <g clipPath={`url(#paper-${id})`} stroke="#5f6368" strokeWidth="1">
        {id === 'squares' &&
          [12, 20, 28, 36].flatMap((p) => [
            <line key={`v${p}`} x1={p} y1="0" x2={p} y2="48" />,
            <line key={`h${p}`} x1="0" y1={p} x2="48" y2={p} />,
          ])}
        {id === 'rules' && [16, 24, 32].map((y) => <line key={y} x1="0" y1={y} x2="48" y2={y} />)}
      </g>
      {id === 'dots' &&
        [14, 24, 34].flatMap((x) =>
          [12, 20, 28, 36].map((y) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="0.9" fill="#5f6368" />
          )),
        )}
      <circle cx="24" cy="24" r="23" stroke={stroke} strokeWidth="1" />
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
      className="flex gap-[10px] px-[9px] py-[6px] max-[400px]:gap-0 max-[400px]:px-1"
    >
      {GRID_IDS.map((id) => (
        <Menu.RadioItem
          key={id}
          value={id}
          className="relative flex h-[98px] w-[78px] cursor-default select-none flex-col items-center gap-[14px] pt-[10px] text-xs outline-none data-[highlighted]:bg-black/5"
        >
          <PaperGlyph id={id} selected={value === id} />
          <Menu.RadioItemIndicator
            keepMounted={false}
            className="absolute top-[11px] left-[13px] flex h-4 w-4 items-center justify-center rounded-full bg-[#4285f4] text-white"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none">
              <path d="M2 5.2 4.2 7.4 8 3" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </Menu.RadioItemIndicator>
          <span className={value === id ? 'font-medium text-[#202124]' : 'text-[#5f6368]'}>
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
 * Keep's colour and size selector: seven colours and a chevron for the rest,
 * then eight dots; the picked colour swells, the picked size is ringed.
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
  const rows = chunk(DRAWING_COLORS.slice(0, expanded ? 28 : 7), 7);
  const colorName = (c: string) => {
    const i = (DRAWING_COLORS as readonly string[]).indexOf(c);
    return i < 7 ? t(`color_${i}`) : `${t('color')} ${c}`;
  };
  const cell =
    'flex w-[42px] flex-none items-center justify-center rounded-[2px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary)';
  return (
    <div className="px-1">
      {rows.map((row, ri) => (
        <div key={row[0]} className="flex items-center">
          {row.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={colorName(c)}
              aria-pressed={color === c}
              onClick={() => onColor(c)}
              className={`${cell} h-[50px]`}
            >
              <span
                className={`block rounded-full transition-[width,height] ${
                  color === c ? 'h-8 w-8' : 'h-5 w-5'
                } ${c === '#FFFFFF' ? 'ring-1 ring-[#dadce0]' : ''}`}
                style={{ background: c }}
              />
            </button>
          ))}
          {ri === 0 && (
            <button
              type="button"
              aria-label={expanded ? t('fewerColors') : t('moreColors')}
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={`${cell} h-[50px] text-[#202124]`}
            >
              <Icon svg={expanded ? expandLessSvg : expandMoreSvg} size={20} />
            </button>
          )}
        </div>
      ))}
      <div className="flex items-center">
        {DRAWING_SIZES.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-label={`${t('size')} ${i + 1}`}
            aria-pressed={sizeIndex === i}
            onClick={() => onSize(i)}
            className={`${cell} h-[51px]`}
          >
            <span
              className={`flex h-[34px] w-[34px] items-center justify-center rounded-full ${
                sizeIndex === i ? 'ring-1 ring-black' : ''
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
