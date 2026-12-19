import type { ItemBlock, ItemContent, ItemMark } from '@openkeep/shared';
import {
  clearItemFormatting,
  itemFields,
  markActive,
  richItemOf,
  setItemBlock,
  toggleItemMark,
} from '@openkeep/shared';
import type { ItemFormat } from '../components/notes/RichItemField.js';
import { setItemSelection } from './item-dom.js';

/** What the format bar shows as pressed for the item that has the caret. */
export interface ItemFormatState {
  block: ItemBlock;
  marks: Record<ItemMark, boolean>;
}

const NATIVE: Record<ItemMark, string> = { b: 'bold', i: 'italic', u: 'underline' };

/**
 * One format command on one item (COMP-02), shared by the editor's checklist
 * and the composer's. Returns the item's new fields, or `null` when the
 * command was a mark on a bare caret: there are no characters to format, so
 * the browser's typing style carries the mark to whatever is typed next (the
 * field's input event then reads it back).
 */
export function applyItemFormat(
  item: ItemContent,
  command: ItemFormat,
  start: number,
  end: number,
  field: HTMLElement | undefined,
): { text: string; html: string } | null {
  const rich = richItemOf(item);
  if (command === 'b' || command === 'i' || command === 'u') {
    if (start === end) {
      if (field) {
        field.focus();
        setItemSelection(field, start);
        field.ownerDocument.execCommand(NATIVE[command]);
      }
      return null;
    }
    return itemFields(toggleItemMark(rich, start, end, command));
  }
  if (command === 'clear') return itemFields(clearItemFormatting(rich, start, end));
  return itemFields(setItemBlock(rich, command));
}

/** The pressed state of the bar for an item and a selection in it. */
export function itemFormatState(
  item: ItemContent,
  start: number,
  end: number,
  field: HTMLElement | undefined,
): ItemFormatState {
  const rich = richItemOf(item);
  // A caret in the field carries the browser's typing style (a mark switched
  // on with nothing selected), which only the browser can tell.
  const caret = start === end && field !== undefined && field.ownerDocument.activeElement === field;
  const mark = (m: ItemMark) =>
    caret ? field.ownerDocument.queryCommandState(NATIVE[m]) : markActive(rich, start, end, m);
  return { block: rich.block, marks: { b: mark('b'), i: mark('i'), u: mark('u') } };
}
