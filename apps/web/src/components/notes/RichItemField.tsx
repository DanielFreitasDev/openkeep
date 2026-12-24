import type { ItemBlock, ItemMark } from '@openkeep/shared';
import {
  deleteItemRange,
  LIMITS,
  renderItemHtml,
  richItemOf,
  runsToInlineHtml,
} from '@openkeep/shared';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { itemSelection, readItemRuns, setItemSelection } from '../../lib/item-dom.js';

/** A formatting command an item understands (Keep's bar and shortcuts). */
export type ItemFormat = ItemMark | ItemBlock | 'clear';

/**
 * Keep's list-item shortcuts, as a command: Ctrl+B/I/U for the marks,
 * Ctrl+Alt+1/2/0 for Heading 1, Heading 2 and Normal text, Ctrl+\ to clear.
 * `code` is read for the digits, since Alt+digit types a symbol on some
 * layouts and the key would never say "1".
 */
export function itemFormatFromKey(e: {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): ItemFormat | null {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return null;
  if (e.altKey) {
    if (e.code === 'Digit1' || e.key === '1') return 'h1';
    if (e.code === 'Digit2' || e.key === '2') return 'h2';
    if (e.code === 'Digit0' || e.key === '0') return 'p';
    return null;
  }
  const letter = e.key.toLowerCase();
  if (letter === 'b') return 'b';
  if (letter === 'i') return 'i';
  if (letter === 'u') return 'u';
  if (e.key === '\\') return 'clear';
  return null;
}

interface RichItemFieldProps {
  text: string;
  html: string;
  readOnly: boolean;
  /** There to be read only, and told as out of reach (a completed item's parent). */
  disabled?: boolean;
  label: string;
  className: string;
  fieldRef: (el: HTMLDivElement | null) => void;
  /** The field's new content, both forms (`html` is `''` when plain). */
  onChange: (text: string, html: string) => void;
  /**
   * Enter, from the keyboard or a soft keyboard, or a paste of several
   * `lines`: the item breaks at the caret. A selection is replaced by the
   * break, as in any editor (ProseMirror, Keep).
   */
  onBreak: (start: number, end: number, lines?: readonly string[]) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  /** The caret or the selection moved inside the field (for the format bar). */
  onSelect?: () => void;
  onFocus?: () => void;
}

/**
 * One checklist item's text, as a single-block rich text field — Keep's list
 * item is a contenteditable too. Uncontrolled like any contenteditable: the
 * DOM is written only when the item changes from outside (an undo, a
 * collaborator, a format command) and no longer reads like the props, which
 * keeps the browser's own caret and typing state out of React's way.
 */
export function RichItemField({
  text,
  html,
  readOnly,
  disabled = false,
  label,
  className,
  fieldRef,
  onChange,
  onBreak,
  onKeyDown,
  onSelect,
  onFocus,
}: RichItemFieldProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const rich = richItemOf({ text, html });
  const inline = runsToInlineHtml(rich.runs);
  const block = rich.block;
  const blockRef = useRef(block);
  blockRef.current = block;
  const onBreakRef = useRef(onBreak);
  onBreakRef.current = onBreak;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Write the DOM only when it no longer says what the item says.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = runsToInlineHtml(readItemRuns(el));
    if (current === inline) return;
    const focused = el.ownerDocument.activeElement === el;
    const selection = focused ? itemSelection(el) : null;
    el.innerHTML = inline;
    if (focused) {
      const length = el.textContent?.length ?? 0;
      setItemSelection(
        el,
        Math.min(selection?.start ?? length, length),
        Math.min(selection?.end ?? length, length),
      );
    }
  }, [inline]);

  // Line breaks never enter an item: Enter splits it (Keep), whether it came
  // as a key or as a soft keyboard's input event, and the browser's own
  // formatting and history commands are this app's to run.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onBeforeInput = (e: InputEvent) => {
      if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
        e.preventDefault();
        if (readOnly) return;
        const length = el.textContent?.length ?? 0;
        const selection = itemSelection(el) ?? { start: length, end: length };
        onBreakRef.current(selection.start, selection.end);
      } else if (e.inputType.startsWith('format') || e.inputType.startsWith('history')) {
        e.preventDefault();
      }
    };
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [readOnly]);

  const editable = !readOnly && !disabled;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a rich text field; no native element holds formatted text
    <div
      ref={(el) => {
        ref.current = el;
        fieldRef(el);
      }}
      role="textbox"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-multiline="false"
      aria-readonly={readOnly || undefined}
      aria-disabled={disabled || undefined}
      contentEditable={editable}
      suppressContentEditableWarning
      spellCheck
      data-block={block}
      className={`list-item-text ${className}`}
      onInput={(e) => {
        const el = e.currentTarget;
        let runs = readItemRuns(el);
        const typed = runs.reduce((n, r) => n + r.text.length, 0);
        const over = typed - LIMITS.itemTextMax;
        if (over > 0) {
          // A full item takes nothing more, and a paste as far as it fits (Keep).
          const caret = itemSelection(el)?.start ?? typed;
          const from = Math.max(0, caret - over);
          runs = deleteItemRange({ block: blockRef.current, runs }, from, from + over).runs;
          el.innerHTML = runsToInlineHtml(runs);
          setItemSelection(el, from, from);
        }
        const nextText = runs.map((r) => r.text).join('');
        onChangeRef.current(nextText, renderItemHtml({ block: blockRef.current, runs }));
      }}
      onPaste={(e) => {
        // Pasted text arrives as text: an item holds its own formatting, not
        // the styles of the page it was copied from. Each of its lines is an
        // item (Keep).
        e.preventDefault();
        if (!editable) return;
        const lines = e.clipboardData.getData('text/plain').split(/\r\n|\r|\n/);
        const selection = lines.length > 1 ? itemSelection(e.currentTarget) : null;
        if (selection) onBreak(selection.start, selection.end, lines);
        else e.currentTarget.ownerDocument.execCommand('insertText', false, lines.join(' '));
      }}
      onDrop={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
      onKeyUp={onSelect}
      onMouseUp={onSelect}
      onSelect={onSelect}
      onFocus={onFocus}
    />
  );
}
