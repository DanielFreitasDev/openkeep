import { findLinks } from '@openkeep/shared';
import { Fragment, useImperativeHandle, useRef, useState } from 'react';
import type { CardLinks } from '../../lib/card-html.js';

export interface TitleHandle {
  /** The words as they read right now. */
  readonly value: string;
  readonly element: HTMLTextAreaElement | null;
  /** The title changed from outside (an undo, a collaborator): the caret stays put. */
  write: (value: string) => void;
}

/** The words with their links marked up, for the layer under the field. */
function linkedWords(text: string, { labels, labelHref }: CardLinks) {
  const links = findLinks(text, labels);
  let at = 0;
  const words = links.map(({ from, to, kind, target }) => {
    const before = text.slice(at, from);
    at = to;
    return (
      <Fragment key={from}>
        {before}
        <a
          tabIndex={-1}
          className="card-link pointer-events-none"
          href={kind === 'label' ? labelHref(target) : target}
        >
          {text.slice(from, to)}
        </a>
      </Fragment>
    );
  });
  return { count: links.length, words: [...words, text.slice(at)] };
}

interface TitleFieldProps {
  handleRef: React.Ref<TitleHandle>;
  defaultValue: string;
  label: string;
  placeholder: string;
  readOnly: boolean;
  /** What the title's addresses and `#labels` link to. */
  links: CardLinks;
  /** Type and padding, which the field shares with the layer under it. */
  className: string;
  /** The same, where Keep's hint and the words over it differ. */
  hintClassName?: string;
  wordsClassName?: string;
  /** The words match what the find bar looks for; the current match is ringed. */
  found?: 'hit' | 'current';
  onChange: (value: string) => void;
  /** Enter or ↓ at the end: the caret goes on to the text, or the list. */
  onLeave: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onClick?: (e: React.MouseEvent) => void;
}

/**
 * The title of an open note and of the composer: it wraps and grows with its
 * words, as Keep's does. A layer with the same words under the field gives the
 * height, marks the links up, and is where a caret position can be measured,
 * none of which a textarea does.
 */
export function TitleField({
  handleRef,
  defaultValue,
  label,
  placeholder,
  readOnly,
  links,
  className,
  hintClassName = '',
  wordsClassName = '',
  found,
  onChange,
  onLeave,
  onFocus,
  onBlur,
  onClick,
}: TitleFieldProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState(defaultValue);
  const { count, words } = linkedWords(text, links);
  const type = `${className} ${text ? wordsClassName : hintClassName}`;

  useImperativeHandle(
    handleRef,
    () => ({
      get value() {
        return ref.current?.value ?? defaultValue;
      },
      get element() {
        return ref.current;
      },
      write: (value) => {
        const el = ref.current;
        if (!el || el.value === value) return;
        const { selectionStart, selectionEnd } = el;
        el.value = value;
        setText(value);
        if (el.ownerDocument.activeElement !== el) return;
        el.setSelectionRange(
          Math.min(selectionStart, value.length),
          Math.min(selectionEnd, value.length),
        );
      },
    }),
    [defaultValue],
  );

  return (
    <div className="grid w-full min-w-0">
      <div
        aria-hidden
        className={`pointer-events-none col-start-1 row-start-1 whitespace-pre-wrap break-words ${type} ${count > 0 ? '' : 'invisible'}`}
      >
        {words}
        {/* The line after a break at the very end, and the only one of an empty title. */}
        {'\u200b'}
      </div>
      <textarea
        ref={ref}
        data-note-title=""
        defaultValue={defaultValue}
        placeholder={placeholder}
        aria-label={label}
        rows={1}
        maxLength={999}
        readOnly={readOnly}
        data-find-current={found === 'current' ? 'true' : undefined}
        className={`col-start-1 row-start-1 block h-full w-full resize-none overflow-hidden bg-transparent outline-none ${type} ${
          count > 0 ? 'title-over-links' : ''
        } ${found ? 'find-field' : ''} ${found === 'current' ? 'find-field-current' : ''}`}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={onClick}
        onKeyDown={(e) => {
          if (readOnly || e.nativeEvent.isComposing || e.shiftKey || e.altKey) return;
          const el = e.currentTarget;
          if (e.ctrlKey || e.metaKey) {
            // The title takes no formatting (Keep), and Ctrl+U would show the page's source.
            if (/^[biu]$/i.test(e.key)) e.preventDefault();
            return;
          }
          const atEnd = el.selectionStart === el.value.length;
          if (!atEnd || (e.key !== 'Enter' && e.key !== 'ArrowDown')) return;
          e.preventDefault();
          onLeave();
        }}
      />
    </div>
  );
}
