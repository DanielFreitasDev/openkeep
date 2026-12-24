import type { ReactNode } from 'react';
import closeSvg from '../../assets/icons/close-18.svg?raw';
import { Icon } from '../Icon.js';

/**
 * Keep's one row under a note's words (MATRIX CARD-16, measured on
 * keep.google.com 2026-12-22): the reminder, the labels, the people the note
 * is shared with and, in the open note, when it was edited. They share a line
 * that wraps, centred on it, 5px 10px around them and 6px over each.
 */
export function ChipRow({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-chip-row=""
      className={`flex min-h-[35px] flex-none flex-wrap items-center px-[10px] py-[5px] ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * The pill Keep draws a reminder and a label in: 30px (3px around a 24px
 * button), 12px corners, 8% black in the light theme and an outline in the
 * dark one, the same on every note colour. It gets as wide as its row, the 6px
 * after it left out of the count.
 */
export const chipClass =
  'group/chip relative mt-[6px] mr-[6px] max-w-full flex-none rounded-[12px] bg-(--k-chip-bg) p-[3px] shadow-[inset_0_0_0_1px_var(--k-chip-outline)]';

/** The button inside the pill, never narrower than 45px with its 5px sides. */
export const chipFaceClass =
  'group/face flex h-6 min-w-[45px] max-w-full items-center justify-center rounded-[9px] px-[5px] py-[3px] outline-none';

/**
 * The button of a pill with an ×: pointed at, or with the focus inside, it
 * gives up 5px and starts at the left. As a block-level box it fills the pill,
 * and a percentage counts as auto while the pill sizes itself, so the pill
 * keeps its width. A touch screen has no hover: there it stays that way.
 */
export const chipFaceRoomClass =
  'group-hover/chip:w-[calc(100%-5px)] group-hover/chip:justify-start group-has-[:focus-visible]/chip:w-[calc(100%-5px)] group-has-[:focus-visible]/chip:justify-start no-hover:w-[calc(100%-5px)] no-hover:justify-start';

/** The words: Google Sans 11px medium in a 1px frame that shows the keyboard focus. */
export const chipTextClass =
  'min-w-0 truncate border border-transparent p-px text-center font-display font-medium text-(--k-chip-text) text-[11px] leading-5 tracking-[0.25px] group-focus-visible/face:border-(--k-focus-frame)';

/**
 * The × over a pill's end while it is pointed at or holds the focus: 20px, 2px
 * in, a 14px glyph at 54% (87% over a grey disc when pointed at). It stays in
 * the Tab order all the time, and in view where nothing hovers.
 */
export function ChipRemove({
  label,
  tooltip = label,
  onRemove,
}: {
  label: string;
  tooltip?: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={tooltip}
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      className="absolute top-[5px] right-[2px] flex h-5 w-5 items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-0 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame) group-hover/chip:opacity-54 group-hover/chip:hover:opacity-87 group-has-[:focus-visible]/chip:opacity-54 no-hover:opacity-54"
    >
      <Icon svg={closeSvg} size={14} />
    </button>
  );
}

/** "+2": the labels that did not fit on a card, a flat 23px tag. */
export function MoreChip({ count }: { count: number }) {
  return (
    <span className="mt-[6px] mr-[6px] cursor-default rounded-[2px] bg-(--k-chip-bg) px-2 py-[5px] font-sans text-[11px] text-on-surface leading-[13px] shadow-[inset_0_0_0_1px_var(--k-chip-outline)]">
      +{count}
    </span>
  );
}

/**
 * How many labels, or people, a card shows: all of them up to three, else two
 * and the count of the rest. The open note and the composer show every one.
 */
export function fitOnCard<T>(all: T[], onCard: boolean): { shown: T[]; more: number } {
  const shown = onCard && all.length > 3 ? all.slice(0, 2) : all;
  return { shown, more: all.length - shown.length };
}
