import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import arrowBackSvg from '../../assets/icons/arrow-back.svg?raw';
import { Icon } from '../Icon.js';
import { textButtonClass } from '../text-button.js';

/**
 * The parts Keep's reminder box is made of (MATRIX REM-01, REM-05, REM-06),
 * measured on keep.google.com and read off its stylesheet on 2026-12-23.
 */

/**
 * The box of the two inner views; the menu's has a line round it. The hair of
 * transparency has Chrome draw its words greyscale, as Keep's are. With no room
 * round it, it scrolls: in the room of its sheet, when it is in one.
 */
export const pickerBoxClass =
  'relative opacity-[0.999] min-w-[300px] rounded-[4px] bg-(--k-menu-bg) text-left font-sans text-(--k-reminder-title) text-[13px] leading-[normal] shadow-(--k-menu-shadow) snug:max-h-[var(--sheet-room,calc(100dvh-16px))] snug:w-full snug:overflow-y-auto';

/** "Save" and "Done". */
export const pickerAnswerClass = `${textButtonClass} aria-disabled:cursor-not-allowed aria-disabled:bg-transparent! aria-disabled:text-(--k-reminder-off)`;

/**
 * Keep's 26px round button. Unlike its toolbars', its tip comes with any focus,
 * the one a view hands over as it opens included.
 */
export function RoundButton({
  svg,
  label,
  className = '',
  ...rest
}: { svg: string; label: string } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      data-tooltip-on-focus=""
      className={`flex h-[26px] w-[26px] items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame) focus-visible:opacity-87 ${className}`}
      {...rest}
    >
      <Icon svg={svg} size={18} />
    </button>
  );
}

/** The head of the two inner views, which start with the focus on its arrow. */
export function PickerHead({ title, onBack }: { title: string; onBack: () => void }) {
  const { t } = useTranslation('shell');
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => backRef.current?.focus(), []);
  return (
    <>
      <RoundButton
        ref={backRef}
        svg={arrowBackSvg}
        label={t('goBack')}
        onClick={onBack}
        className="absolute top-[10px] left-[10px]"
      />
      <div className="p-[15px] pl-[40px] text-[14px] leading-4">{title}</div>
      <PickerRule />
    </>
  );
}

export const PickerRule = () => <div className="h-px bg-(--k-reminder-rule)" />;

const inputClass =
  'h-[26px] border-(--k-field-rule) border-b bg-transparent p-0 font-sans text-(--k-reminder-item) text-[13px] outline-none focus:border-(--k-field-focus) focus:shadow-[inset_0_-1px_0_var(--k-field-focus)] aria-invalid:border-(--k-field-problem) aria-invalid:focus:border-(--k-field-problem) aria-invalid:focus:shadow-[inset_0_-1px_0_var(--k-field-problem)]';

/**
 * One of Keep's underlined fields, written in freely: what is typed counts as
 * the focus leaves it (`onCommit`) or key by key (`onType`), and then gives way
 * to the value as it reads.
 */
export function PickInput({
  value,
  label,
  wrong = false,
  onType,
  onCommit,
  onEnter,
  onArrowDown,
  className = '',
  ...rest
}: {
  value: string;
  label: string;
  wrong?: boolean;
  onType?: (text: string) => void;
  onCommit?: (text: string) => void;
  onEnter?: () => void;
  onArrowDown?: () => void;
} & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown'>) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    setTyped(null);
    onCommit?.(typed);
  };
  return (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      aria-invalid={wrong || undefined}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value);
        onType?.(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        const act = e.key === 'Enter' ? onEnter : e.key === 'ArrowDown' ? onArrowDown : undefined;
        if (!act) return;
        e.preventDefault();
        commit();
        act();
      }}
      className={`${inputClass} ${className}`}
      {...rest}
    />
  );
}

/**
 * A field with the button at its end and what hangs under it, which goes away
 * when the focus leaves the three of them.
 */
export function HangingField({
  onLeave,
  className = '',
  children,
}: {
  onLeave: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears the focus leave what it holds
    <div
      className={`relative ${className}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onLeave();
      }}
    >
      {children}
    </div>
  );
}

/**
 * What hangs under a field, moved where it can be reached: over the field when
 * only there the window has room, and to the left when it would go past the
 * edge. Keep's always goes down and to the right, and can end outside the
 * window. A box that scrolls (a sheet, a low window) grows to hold it, and stays
 * so: what is pressed next would otherwise move away as this one closes.
 */
export function Hanging({ className = '', children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ over, back }, setMoved] = useState({ over: false, back: false });
  useLayoutEffect(() => {
    const hanging = ref.current;
    const field = hanging?.parentElement?.getBoundingClientRect();
    const box = hanging?.closest<HTMLElement>('[data-reminder-box]');
    if (!hanging || !field || !box) return;
    const { overflowY, maxHeight } = getComputedStyle(box);
    const end = field.left + hanging.offsetWidth;
    if (overflowY !== 'auto') {
      const below = window.innerHeight - field.bottom;
      const over = hanging.offsetHeight > below && field.top > below;
      setMoved({ over, back: end > window.innerWidth });
      return;
    }
    const top = box.getBoundingClientRect().top;
    const foot = field.bottom - top + box.scrollTop + hanging.offsetHeight + 10;
    const held = Number.parseFloat(box.style.minHeight) || 0;
    box.style.minHeight = `${Math.max(held, Math.min(foot, Number.parseFloat(maxHeight)))}px`;
    box.scrollTop = Math.max(box.scrollTop, foot - box.clientHeight);
    setMoved({ over: false, back: end > box.getBoundingClientRect().left + box.clientWidth });
  }, []);
  return (
    <div
      ref={ref}
      className={`absolute z-10 ${over ? 'bottom-full' : 'top-full'} ${back ? 'right-0' : 'left-0'} ${className}`}
    >
      {children}
    </div>
  );
}

export interface Option {
  key: string;
  label: string;
  /** What stands at the end of the row: the time it means. */
  detail?: string;
  icon?: string;
  off?: boolean;
  onPick: () => void;
}

/**
 * Keep's menus in this box: the focus stays on the list, or in the field it
 * hangs from, and one row at a time is lit, by the pointer or by the keys.
 */
export function OptionList({
  options,
  label,
  focused,
  className = 'box-content w-full border border-(--k-reminder-border) shadow-(--k-menu-shadow)',
  rowClass = 'px-[15px] py-[10px]',
  detailClass = 'text-(--k-reminder-slot)',
  children,
}: {
  options: Option[];
  label: string;
  /** Takes the focus as it opens. */
  focused: boolean;
  className?: string;
  rowClass?: string;
  detailClass?: string;
  /** What stands over the rows. */
  children?: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(-1);
  useEffect(() => {
    if (focused) ref.current?.focus({ preventScroll: true });
  }, [focused]);

  const step = (by: 1 | -1, from: number) => {
    for (let i = 1; i <= options.length; i++) {
      const next = (from + by * i + options.length * 2) % options.length;
      if (!options[next]?.off) {
        setLit(next);
        return;
      }
    }
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') step(1, lit);
    else if (e.key === 'ArrowUp') step(-1, lit === -1 ? options.length : lit);
    else if (e.key === 'Home') step(1, -1);
    else if (e.key === 'End') step(-1, options.length);
    else if (e.key === 'Enter' || e.key === ' ') options[lit]?.onPick();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={lit === -1 ? undefined : `${id}${lit}`}
      onKeyDown={onKeyDown}
      onPointerLeave={() => setLit(-1)}
      className={`bg-(--k-menu-bg) py-[6px] outline-none ${className}`}
    >
      {children}
      {options.map((option, i) => (
        <button
          key={option.key}
          id={`${id}${i}`}
          type="button"
          role="menuitem"
          tabIndex={-1}
          aria-disabled={option.off || undefined}
          onMouseDown={(e) => {
            // What was being typed in the field counts first, then the choice.
            e.preventDefault();
            ref.current?.focus({ preventScroll: true });
          }}
          onPointerMove={() => setLit(option.off ? -1 : i)}
          onClick={() => !option.off && option.onPick()}
          className={`flex w-full text-left text-(--k-reminder-item) outline-none aria-disabled:cursor-default aria-disabled:text-(--k-reminder-off) ${rowClass} ${
            lit === i ? 'bg-(--k-reminder-hover) active:bg-(--k-reminder-pressed)' : ''
          }`}
        >
          {option.icon && (
            <Icon
              svg={option.icon}
              size={15}
              className="mr-[10px] flex-none text-(--k-reminder-title)"
            />
          )}
          <span className="mr-[10px] min-w-0 flex-1">{option.label}</span>
          {option.detail && (
            <span className={`max-w-[200px] text-right ${option.off ? '' : detailClass}`}>
              {option.detail}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
