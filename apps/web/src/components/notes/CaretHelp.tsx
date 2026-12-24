import { flattenLabelTree, LIMITS, parseNoteLinkHref, type TextLink } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import type { Editor } from '@tiptap/react';
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import addSvg from '../../assets/icons/add.svg?raw';
import checkedSvg from '../../assets/icons/check-box-filled.svg?raw';
import labelSvg from '../../assets/icons/label-filled.svg?raw';
import openInNewSvg from '../../assets/icons/open-in-new-14.svg?raw';
import trashSvg from '../../assets/icons/trash-nav.svg?raw';
import { useDismissTip } from '../../hooks/use-tip.js';
import { RELINK_MS } from '../../lib/body-links.js';
import type { CardLinks } from '../../lib/card-html.js';
import {
  bestOption,
  completedOptions,
  hashWord,
  labelOptions,
  type MenuOption,
  nextOption,
} from '../../lib/caret-menu.js';
import { type CaretSpot, caretSpot, sameSpot } from '../../lib/caret-spot.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { Icon } from '../Icon.js';
import { CreateLabelText } from '../labels/CreateLabelText.js';
import type { ChecklistHandle } from './ChecklistEditor.js';

/** The caret is in a link. `passed`: the keyboard has been through the bubble already. */
interface LinkHelp {
  kind: 'link';
  spot: CaretSpot;
  link: TextLink;
  passed: boolean;
}

/** The word from `from` to the caret can be finished in these ways. */
interface MenuHelp {
  kind: 'menu';
  spot: CaretSpot;
  from: number;
  options: MenuOption[];
  active: number | null;
  /** The arrows chose the active row, which then stands out more (Keep). */
  keyed?: boolean;
}

/** The side of the square the boxes hang from: it tells how far the note is still scaled. */
const RULER = 100;
/** Under this many pixels, about three rows, a menu goes over the caret instead. */
const ROOM_MIN = 90;

interface CaretHelpProps {
  editor: Editor | null;
  list: React.RefObject<ChecklistHandle | null>;
  /** What the words here link to. */
  links: CardLinks;
  /** Finishes words for who writes; a reader only follows links. */
  canEdit: boolean;
  onLabel: (labelId: string, on: boolean) => void;
  /** Makes the label at a typed path, and puts it on the note. */
  onCreateLabel: (path: string) => void;
  /** Opens a note the words link to in place; without it, in a new tab. */
  onOpenNote?: (noteId: string) => void;
  announce: (text: string) => void;
}

/**
 * What Keep offers at the caret, in the title, the text and the items: over a
 * link, a bubble to open it (a click in the words only places the caret); and
 * after a `#` or the first letters of a completed item, a menu that finishes
 * the word. It goes straight inside the box that holds the fields.
 */
export function CaretHelp({
  editor,
  list,
  links,
  canEdit,
  onLabel,
  onCreateLabel,
  onOpenNote,
  announce,
}: CaretHelpProps) {
  const { t } = useTranslation(['editor', 'labels']);
  const { data: labels } = useQuery(labelsQuery);
  const dismissTip = useDismissTip();
  const menuId = useId();
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [help, setHelp] = useState<LinkHelp | MenuHelp | null>(null);
  /** The same, for the events that come before the next render. */
  const helpRef = useRef(help);
  /** Where the caret was typing, or its bubble was dismissed: nothing opens there until it moves. */
  const quietRef = useRef<CaretSpot | null>(null);
  const relinkRef = useRef<number | undefined>(undefined);
  /** The change is this component's own. */
  const writingRef = useRef(false);

  const show = (next: LinkHelp | MenuHelp | null) => {
    helpRef.current = next;
    setHelp(next);
  };
  const spotNow = () => {
    const root = anchorRef.current?.parentElement;
    return root ? caretSpot(root, editor) : null;
  };
  /** The words were changed: their links are read again once they settle, as the text's are. */
  const settle = () => {
    show(null);
    quietRef.current = spotNow();
    window.clearTimeout(relinkRef.current);
    relinkRef.current = window.setTimeout(() => {
      quietRef.current = null;
      onMoved();
    }, RELINK_MS);
  };

  const menuAt = (spot: CaretSpot): MenuHelp | null => {
    if (!canEdit) return null;
    const title = spot.kind === 'title';
    const word = hashWord(spot.text, spot.at);
    const options = word
      ? labelOptions(flattenLabelTree(labels ?? []), word.query, {
          full: (labels?.length ?? 0) >= LIMITS.labelsPerUserMax,
          max: title ? Number.POSITIVE_INFINITY : undefined,
        })
      : spot.kind === 'item'
        ? completedOptions(list.current?.completed() ?? [], spot.text)
        : [];
    if (options.length === 0) return null;
    const active = title && word ? bestOption(options, word.query) : null;
    return { kind: 'menu', spot, from: word?.from ?? 0, options, active };
  };

  const onTyped = useEffectEvent(() => {
    if (writingRef.current) return;
    const spot = spotNow();
    const menu = spot && menuAt(spot);
    settle();
    if (!menu) return;
    window.clearTimeout(relinkRef.current);
    if (spot.kind === 'title') {
      // Whoever got here knows what Keep's tip about it says.
      dismissTip('quick-labels');
      if (spot.at - menu.from === 1) announce(t('labels:menuOpened'));
    }
    show(menu);
  });

  const onMoved = useEffectEvent(() => {
    // In the bubble's own controls, the caret is where it was.
    if (boxRef.current?.contains(document.activeElement)) return;
    const spot = spotNow();
    if (quietRef.current && sameSpot(quietRef.current, spot)) return;
    quietRef.current = null;
    window.clearTimeout(relinkRef.current);
    const link = spot?.links(links.labels).find(({ from, to }) => from <= spot.at && spot.at <= to);
    const now = helpRef.current;
    if (!spot || !link) {
      if (now) show(null);
      return;
    }
    const same =
      now?.kind === 'link' &&
      now.spot.field === spot.field &&
      now.spot.start === spot.start &&
      now.link.from === link.from &&
      now.link.target === link.target;
    if (!same) announce(t(link.kind === 'label' ? 'goToLabelShown' : 'openLinkShown'));
    show({ kind: 'link', spot, link, passed: same && now.passed && now.spot.at === spot.at });
  });

  /** A click on a link asks for its bubble, even where it was dismissed and the caret still is. */
  const onClicked = useEffectEvent((e: Event) => {
    if (helpRef.current || boxRef.current?.contains(e.target as Node)) return;
    quietRef.current = null;
    onMoved();
  });

  const dismiss = (now: LinkHelp | MenuHelp) => {
    quietRef.current = now.spot;
    show(null);
  };

  const pick = (now: MenuHelp, option: MenuOption) => {
    if (option.kind === 'create' && option.full) return;
    const { spot, from } = now;
    const title = spot.kind === 'title';
    if (option.kind === 'item') list.current?.takeCompleted(option.key);
    else {
      writingRef.current = true;
      spot.write(from, spot.at, `#${option.name}`);
      writingRef.current = false;
      if (option.kind === 'label') onLabel(option.id, true);
      else onCreateLabel(option.text);
    }
    if (!title) announce(t('suggestionAdded', { text: option.text }));
    else {
      const said = option.kind === 'create' ? 'labels:labelCreated' : 'labels:labelAdded';
      announce(t(said, { name: option.text }));
    }
    settle();
  };

  /** A key for the open menu; false when it is the field's after all. */
  const menuKey = (now: MenuHelp, { key, shiftKey }: KeyboardEvent): boolean => {
    const title = now.spot.kind === 'title';
    const move = (delta: 1 | -1) =>
      show({ ...now, active: nextOption(now.options, now.active, delta, title), keyed: true });
    const option = now.active === null ? undefined : now.options[now.active];
    if (key === 'Escape') dismiss(now);
    else if (key === 'ArrowDown') move(1);
    else if (key === 'ArrowUp') move(-1);
    else if ((key === 'Enter' || (key === 'Tab' && title && !shiftKey)) && option) {
      pick(now, option);
    } else if (key === 'Tab' && !shiftKey) move(1);
    else if (key === 'Tab' && !title && now.active) move(-1);
    else {
      if (key === 'Tab') dismiss(now);
      return false;
    }
    return true;
  };

  /** Tab goes from the link into its bubble, and out of it back to the words (Keep). */
  const linkKey = (now: LinkHelp, { key, shiftKey, target }: KeyboardEvent): boolean => {
    const stops = [...(boxRef.current?.querySelectorAll<HTMLElement>('a, button') ?? [])];
    const at = stops.indexOf(target as HTMLElement);
    if (key === 'Escape') {
      dismiss(now);
      if (at >= 0) now.spot.resume();
      return true;
    }
    // Once through is enough: the next Tab goes on to what comes after the words.
    if (key !== 'Tab' || (at < 0 && (shiftKey || now.passed))) return false;
    const next = stops[at + (shiftKey ? -1 : 1)];
    if (next) next.focus();
    else {
      show({ ...now, passed: !shiftKey });
      now.spot.resume();
    }
    return true;
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const now = helpRef.current;
    if (!now || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(now.kind === 'menu' ? menuKey(now, e) : linkKey(now, e))) return;
    e.preventDefault();
    e.stopPropagation();
  });

  const onLeft = useEffectEvent((e: FocusEvent) => {
    const now = helpRef.current;
    const to = e.relatedTarget as Node | null;
    // Another tab or window has the focus, or it only went between the words and the bubble.
    if (!now || !document.hasFocus()) return;
    if (to === now.spot.field || boxRef.current?.contains(to)) return;
    show(null);
  });

  /** Puts the box where its words are, and out of sight with them when they scroll away. */
  const place = useEffectEvent((scroller?: Element) => {
    const now = helpRef.current;
    const box = boxRef.current;
    const ruler = anchorRef.current?.getBoundingClientRect();
    if (!now || !box || !ruler) return;
    const { rect, kind, at } = now.spot;
    const menu = now.kind === 'menu';
    const title = menu && kind === 'title';
    const words = !menu
      ? rect(now.link.from, now.link.to)
      : title
        ? rect(now.from, now.from + 1)
        : rect(at - 1, at);
    let top = !menu ? words.bottom : title ? words.top + 20 : words.bottom + 2;
    if (menu) {
      const below = window.innerHeight - top - 10;
      const above = words.top - 12;
      const over = below < ROOM_MIN && above > below;
      if (!title) box.style.maxHeight = `${over ? above : below}px`;
      if (over) top = words.top - 2 - box.offsetHeight;
    }
    const left = Math.max(0, Math.min(words.left, window.innerWidth - box.offsetWidth));
    box.style.left = `${((left - ruler.left) * RULER) / ruler.width}px`;
    box.style.top = `${((top - ruler.top) * RULER) / ruler.height}px`;
    if (!scroller) return;
    const area = scroller.getBoundingClientRect();
    const seen = words.bottom > area.top && words.bottom <= area.bottom;
    box.style.visibility = seen ? '' : 'hidden';
  });

  useEffect(() => {
    const root = anchorRef.current?.parentElement;
    if (!root) return;
    // The body reports its own changes, once ProseMirror has taken them in.
    const onInput = (e: Event) => {
      if (e.target !== editor?.view.dom) onTyped();
    };
    const onUpdate = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      if (transaction.getMeta('history$')) onMoved();
      else onTyped();
    };
    const onScroll = (e: Event) => place(e.target as Element);
    const resized = new ResizeObserver(() => place());
    root.addEventListener('input', onInput);
    root.addEventListener('click', onClicked);
    root.addEventListener('keydown', onKey, true);
    root.addEventListener('focusout', onLeft);
    root.addEventListener('scroll', onScroll, true);
    resized.observe(root);
    document.addEventListener('selectionchange', onMoved);
    editor?.on('update', onUpdate);
    editor?.on('selectionUpdate', onMoved);
    return () => {
      root.removeEventListener('input', onInput);
      root.removeEventListener('click', onClicked);
      root.removeEventListener('keydown', onKey, true);
      root.removeEventListener('focusout', onLeft);
      root.removeEventListener('scroll', onScroll, true);
      resized.disconnect();
      document.removeEventListener('selectionchange', onMoved);
      editor?.off('update', onUpdate);
      editor?.off('selectionUpdate', onMoved);
      window.clearTimeout(relinkRef.current);
    };
  }, [editor]);

  // The field keeps the focus, so it says which row the keyboard is on.
  useLayoutEffect(() => {
    place();
    if (help?.kind !== 'menu') return;
    const { field } = help.spot;
    const row = help.active === null ? null : document.getElementById(`${menuId}-${help.active}`);
    field.setAttribute('aria-autocomplete', 'list');
    field.setAttribute('aria-controls', menuId);
    if (row) {
      field.setAttribute('aria-activedescendant', row.id);
      row.scrollIntoView({ block: 'nearest' });
    }
    return () => {
      field.removeAttribute('aria-autocomplete');
      field.removeAttribute('aria-controls');
      field.removeAttribute('aria-activedescendant');
    };
  }, [help, menuId]);

  return (
    <div
      ref={anchorRef}
      className="pointer-events-none absolute top-0 left-0 z-50 *:pointer-events-auto"
      style={{ width: RULER, height: RULER }}
    >
      {help?.kind === 'link' && (
        <LinkBubble
          boxRef={boxRef}
          link={help.link}
          labelHref={links.labelHref}
          onOpenNote={onOpenNote}
          onOpenLabel={() => dismiss(help)}
          onRemoveLabel={() => {
            onLabel(help.link.target, false);
            dismiss(help);
            help.spot.resume();
          }}
        />
      )}
      {help?.kind === 'menu' && (
        <CaretMenu
          boxRef={boxRef}
          id={menuId}
          inTitle={help.spot.kind === 'title'}
          options={help.options}
          active={help.active}
          keyed={help.keyed === true}
          onActive={(active) => show({ ...help, active, keyed: false })}
          onPick={(option) => pick(help, option)}
        />
      )}
    </div>
  );
}

/** A press on a box must not take the caret out of the words. */
const keepCaret = (e: React.MouseEvent) => e.preventDefault();

function LinkBubble({
  boxRef,
  link: { kind, target },
  labelHref,
  onOpenNote,
  onOpenLabel,
  onRemoveLabel,
}: {
  boxRef: React.Ref<HTMLDivElement>;
  link: TextLink;
  labelHref: CardLinks['labelHref'];
  onOpenNote?: (noteId: string) => void;
  onOpenLabel: () => void;
  onRemoveLabel: () => void;
}) {
  const { t } = useTranslation(['editor', 'labels']);
  const label = kind === 'label';
  const noteId = label ? null : parseNoteLinkHref(target);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps the press from moving the focus
    <div
      ref={boxRef}
      data-link-bubble=""
      onMouseDown={keepCaret}
      className={`absolute flex items-center whitespace-nowrap rounded-lg bg-[#202124] px-[10px] font-sans text-[#e8eaed] text-[13px] leading-[normal] shadow-(--k-menu-shadow) ${label ? 'py-[5px]' : 'py-[10px]'}`}
    >
      <a
        href={label ? labelHref(target) : target}
        target={kind === 'mail' ? undefined : '_blank'}
        rel="noopener noreferrer nofollow"
        className={`relative outline-none hover:underline focus-visible:underline ${
          label ? 'mr-[10px] border-[#80868b] border-r pr-[15px]' : 'pl-5'
        }`}
        onClick={(e) => {
          if (label) onOpenLabel();
          else if (noteId && onOpenNote) {
            e.preventDefault();
            onOpenNote(noteId);
          }
        }}
      >
        {!label && <Icon svg={openInNewSvg} size={14} className="absolute top-px left-0" />}
        {t(label ? 'goToLabel' : 'openLink')}
      </a>
      {label && (
        <button
          type="button"
          aria-label={t('labels:remove')}
          onClick={onRemoveLabel}
          className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-transparent text-white outline-none hover:bg-[rgba(95,99,104,0.157)] hover:opacity-87 focus-visible:border-white/60"
        >
          <Icon svg={trashSvg} size={18} />
        </button>
      )}
    </div>
  );
}

const OPTION_ICON = { label: labelSvg, create: addSvg, item: checkedSvg };

/** The menu under a word: Keep's plain list in the text and the items, its older label menu in the title. */
function CaretMenu({
  boxRef,
  id,
  inTitle,
  options,
  active,
  keyed,
  onActive,
  onPick,
}: {
  boxRef: React.Ref<HTMLDivElement>;
  id: string;
  inTitle: boolean;
  options: readonly MenuOption[];
  active: number | null;
  keyed: boolean;
  onActive: (index: number) => void;
  onPick: (option: MenuOption) => void;
}) {
  const { t } = useTranslation(['editor', 'labels']);
  const what = t(options[0]?.kind === 'item' ? 'checkedItem' : 'labels:label');
  const words = (option: MenuOption) =>
    option.kind === 'create'
      ? t(inTitle ? 'labels:createLabelNamed' : 'labels:createLabelOption', { name: option.text })
      : option.text;
  // The field keeps the focus, and says which row is the active one.
  const row = (option: MenuOption, i: number) => {
    const full = option.kind === 'create' && option.full;
    return {
      id: `${id}-${i}`,
      role: 'option',
      'aria-selected': i === active,
      'aria-disabled': full || undefined,
      'aria-label': inTitle ? (full ? undefined : words(option)) : `${what}, ${words(option)}`,
      // A menu that opens under a resting pointer has nothing picked by it.
      onMouseMove: () => i !== active && !full && onActive(i),
      onClick: () => onPick(option),
    };
  };

  if (!inTitle) {
    return (
      <div
        ref={boxRef}
        id={id}
        role="listbox"
        aria-label={what}
        onMouseDown={keepCaret}
        className="absolute min-w-[150px] overflow-y-auto bg-(--k-label-picker-bg) font-[Arial,sans-serif] text-[13px] text-on-surface leading-5 shadow-[0_0_4px_rgba(0,0,0,0.2)]"
      >
        {options.map((option, i) => (
          <div
            key={`${option.kind} ${option.text}`}
            {...row(option, i)}
            className={`flex h-[30px] cursor-pointer whitespace-nowrap p-[5px] aria-disabled:opacity-71 ${i === active ? 'bg-(--k-caret-row)' : ''}`}
          >
            <Icon
              svg={OPTION_ICON[option.kind]}
              size={18}
              className="mr-[5px] flex-none text-(--k-glyph) opacity-54"
            />
            {option.kind === 'item' ? (
              <span>
                <b>{option.typed}</b>
                {option.text.slice(option.typed.length)}
              </span>
            ) : (
              words(option)
            )}
          </div>
        ))}
      </div>
    );
  }

  const lit = keyed ? 'bg-(--k-caret-row)' : 'bg-(--k-caret-row-faint)';
  const create = options.findIndex((option) => option.kind === 'create');
  const known = create < 0 ? options : options.slice(0, create);
  return (
    <div
      ref={boxRef}
      id={id}
      role="listbox"
      aria-label={what}
      onMouseDown={keepCaret}
      className="absolute w-[225px] rounded-[2px] bg-(--k-label-picker-bg) font-sans text-(--k-label-picker-text) text-[13px] leading-[normal] shadow-(--k-menu-shadow)"
    >
      {known.length > 0 && (
        <div className="max-h-[250px] overflow-y-auto py-[6px]">
          {known.map((option, i) => (
            <div
              key={option.text}
              {...row(option, i)}
              className={`cursor-pointer px-[10px] pt-[5px] pb-[3px] ${i === active ? lit : ''}`}
            >
              <div className="ml-[7px] max-w-[160px] break-words pt-0.5">{option.text}</div>
            </div>
          ))}
        </div>
      )}
      {options[create]?.kind === 'create' && (
        <div
          {...row(options[create], create)}
          className={`flex min-h-[30px] cursor-pointer items-start border-(--outline-variant) border-t px-[10px] pt-[5px] pb-[3px] aria-disabled:cursor-default ${create === active ? lit : ''}`}
        >
          <CreateLabelText name={options[create].text} full={options[create].full} />
        </div>
      )}
    </div>
  );
}
