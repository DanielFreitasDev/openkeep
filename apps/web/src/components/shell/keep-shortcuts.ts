/**
 * Keep's keyboard-shortcuts dialog, row by row (read off keep.google.com in
 * English, Portuguese and Spanish, 2026-12-19). Kept apart from the dialog so
 * the literal text-parity test can check the keys without rendering it.
 */
export type ShortcutGroup = 'navigation' | 'application' | 'actions' | 'editor';

/**
 * Keep's own list, in its order and with its keys as it prints them: pairs
 * share a row ("j / k"), and the editor's two ways out each get one. Keep
 * prints the keys the same in every language; each row also carries Keep's
 * spoken description ("Press j for previous and k for next"), which is what a
 * screen reader reads in the row's second cell while the keys stay visual.
 */
export const KEEP_SHORTCUT_ROWS: {
  group: ShortcutGroup;
  labelKey: string;
  descKey: string;
  keys: string;
}[] = [
  { group: 'navigation', labelKey: 'keep_navNote', descKey: 'keep_navNote_desc', keys: 'j / k' },
  {
    group: 'navigation',
    labelKey: 'keep_moveNote',
    descKey: 'keep_moveNote_desc',
    keys: 'Shift + j / k',
  },
  {
    group: 'navigation',
    labelKey: 'keep_navItem',
    descKey: 'keep_navItem_desc',
    keys: 'Ctrl + o / p',
  },
  {
    group: 'navigation',
    labelKey: 'keep_moveItem',
    descKey: 'keep_moveItem_desc',
    keys: 'Ctrl + Shift + o / p',
  },
  {
    group: 'application',
    labelKey: 'keep_composeNote',
    descKey: 'keep_composeNote_desc',
    keys: 'c',
  },
  {
    group: 'application',
    labelKey: 'keep_composeList',
    descKey: 'keep_composeList_desc',
    keys: 'l',
  },
  { group: 'application', labelKey: 'keep_search', descKey: 'keep_search_desc', keys: '/' },
  {
    group: 'application',
    labelKey: 'keep_selectAll',
    descKey: 'keep_selectAll_desc',
    keys: 'Ctrl + a',
  },
  { group: 'application', labelKey: 'keep_help', descKey: 'keep_help_desc', keys: '?, Ctrl + /' },
  { group: 'application', labelKey: 'keep_feedback', descKey: 'keep_feedback_desc', keys: '@' },
  { group: 'actions', labelKey: 'keep_archive', descKey: 'keep_archive_desc', keys: 'e' },
  { group: 'actions', labelKey: 'keep_trash', descKey: 'keep_trash_desc', keys: '#' },
  { group: 'actions', labelKey: 'keep_pin', descKey: 'keep_pin_desc', keys: 'f' },
  { group: 'actions', labelKey: 'keep_select', descKey: 'keep_select_desc', keys: 'x' },
  {
    group: 'actions',
    labelKey: 'keep_toggleView',
    descKey: 'keep_toggleView_desc',
    keys: 'Ctrl + g',
  },
  { group: 'editor', labelKey: 'keep_finish', descKey: 'keep_finishEsc_desc', keys: 'Esc' },
  {
    group: 'editor',
    labelKey: 'keep_finish',
    descKey: 'keep_finishEnter_desc',
    keys: 'Ctrl + Enter',
  },
  {
    group: 'editor',
    labelKey: 'keep_toggleCheckboxes',
    descKey: 'keep_toggleCheckboxes_desc',
    keys: 'Ctrl + Shift + 8 / 9',
  },
  { group: 'editor', labelKey: 'keep_indent', descKey: 'keep_indent_desc', keys: 'Ctrl + ] / [' },
  { group: 'editor', labelKey: 'keep_bold', descKey: 'keep_bold_desc', keys: 'Ctrl + b' },
  { group: 'editor', labelKey: 'keep_italic', descKey: 'keep_italic_desc', keys: 'Ctrl + i' },
  { group: 'editor', labelKey: 'keep_underline', descKey: 'keep_underline_desc', keys: 'Ctrl + u' },
  {
    group: 'editor',
    labelKey: 'keep_normalText',
    descKey: 'keep_normalText_desc',
    keys: 'Ctrl + Alt + 0',
  },
  {
    group: 'editor',
    labelKey: 'keep_heading1',
    descKey: 'keep_heading1_desc',
    keys: 'Ctrl + Alt + 1',
  },
  {
    group: 'editor',
    labelKey: 'keep_heading2',
    descKey: 'keep_heading2_desc',
    keys: 'Ctrl + Alt + 2',
  },
  {
    group: 'editor',
    labelKey: 'keep_clearFormatting',
    descKey: 'keep_clearFormatting_desc',
    keys: 'Ctrl + \\',
  },
  {
    group: 'editor',
    labelKey: 'keep_focusToolbar',
    descKey: 'keep_focusToolbar_desc',
    keys: 'Alt + F10, Ctrl + Alt + t',
  },
];

export const KEEP_SHORTCUT_GROUPS: ShortcutGroup[] = [
  'navigation',
  'application',
  'actions',
  'editor',
];
