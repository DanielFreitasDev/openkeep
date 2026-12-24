export type NoteKey = 'close' | 'list' | 'clearFormatting' | 'toolbar' | 'save' | 'undo' | 'redo';

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/**
 * What a key asks of the note being written, in the composer and in an open
 * note alike: Escape or Ctrl+Enter closes it, Ctrl+Shift+8 (or 9) shows and
 * hides the checkboxes, Ctrl+\ clears the formatting, Alt+F10 (or Ctrl+Alt+T)
 * goes to the toolbar. Ctrl+S saves, so the browser must not offer to save the
 * page (Keep's script, 2026-12-22).
 */
export function noteKey(e: KeyPress): NoteKey | null {
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) return 'close';
  if (e.key === 'F10' && e.altKey) return 'toolbar';
  if (!mod) return null;
  // With Shift the digit may arrive as the character above it.
  if (e.ctrlKey && e.shiftKey && (/^[89]$/.test(e.key) || /^Digit[89]$/.test(e.code))) {
    return 'list';
  }
  if (e.altKey) return e.code === 'KeyT' ? 'toolbar' : null;
  if (e.key === '\\') return 'clearFormatting';
  const letter = e.key.toLowerCase();
  if (letter === 's' && !e.shiftKey) return 'save';
  if (letter === 'y' || (letter === 'z' && e.shiftKey)) return 'redo';
  return letter === 'z' ? 'undo' : null;
}
