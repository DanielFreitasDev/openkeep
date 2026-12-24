import { type RefObject, useEffect, useEffectEvent, useState } from 'react';

/** The half of a note its formatting bar acts on: the text, or the items of its list. */
export type FormatTarget = 'body' | 'items';

export interface Formatting {
  /** Where the caret is; null where there is nothing to format. */
  target: FormatTarget | null;
  /** Whether the bar is up. */
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Puts the bar away, the next one to act on `target`. */
  restart: (target: FormatTarget | null) => void;
}

const isTextField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLElement && target.matches('input, textarea');

/**
 * A note's formatting bar and its button, which go by the page's text selection
 * and not by the focus, as Keep's do (keep.google.com, 2026-12-23). A button
 * pressed with the mouse, or reached with the toolbar's key, leaves the caret
 * in the text, and the bar up. Out of the text (the title, another field, the
 * note's bare ground, the next control) there is nothing to format: the button
 * goes off and the bar closes.
 */
export function useFormatting(
  /** The note's own element. */
  noteRef: RefObject<HTMLElement | null>,
  /** Where the caret goes as the note opens. */
  start: FormatTarget,
  /** Off while the note takes no formatting: closed, or showing its people. */
  active: boolean,
): Formatting {
  const [target, setTarget] = useState<FormatTarget | null>(start);
  const [open, setOpen] = useState(false);

  const follow = useEffectEvent((at: Node | null) => {
    const element = at instanceof Element ? at : at?.parentElement;
    // A link's address is typed into the bar itself (extras).
    if (element?.closest('[role="toolbar"]')) return;
    const field = element?.closest('[contenteditable="true"]');
    if (!field || !noteRef.current?.contains(field)) {
      setTarget(null);
      setOpen(false);
    } else {
      setTarget(field.closest('.note-editor') ? 'body' : 'items');
    }
  });

  useEffect(() => {
    if (!active) return;
    const onSelection = () => follow(document.getSelection()?.anchorNode ?? null);
    // Firefox leaves the selection in the text when a field takes the focus.
    const onFocus = (e: FocusEvent) => {
      if (isTextField(e.target)) follow(e.target);
    };
    // Tab does not move the selection by itself. Keep lets go of it, unless a
    // menu at the caret took the key.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target instanceof HTMLElement && e.target.isContentEditable) {
        document.getSelection()?.removeAllRanges();
        // `selectionchange` comes late on a busy machine: the next Tab would
        // stop at the button just before it goes off, and lose the focus.
        follow(null);
      }
    };
    document.addEventListener('selectionchange', onSelection);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKey);
    };
  }, [active]);

  return {
    target,
    open,
    setOpen,
    restart: (next) => {
      setTarget(next);
      setOpen(false);
    },
  };
}
