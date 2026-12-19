import { Dialog } from '@base-ui/react/dialog';
import { SHORTCUTS } from '@openkeep/shared';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useHalfPixelSnap } from '../../hooks/use-half-pixel-snap.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';

type Group = 'navigation' | 'application' | 'actions' | 'editor';

/**
 * Keep's own list, in its order and with its keys as it prints them: pairs
 * share a row ("j / k"), and the editor's two ways out each get one.
 */
const KEEP_ROWS: { group: Group; labelKey: string; keys: string }[] = [
  { group: 'navigation', labelKey: 'keep_navNote', keys: 'j / k' },
  { group: 'navigation', labelKey: 'keep_moveNote', keys: 'Shift + j / k' },
  { group: 'navigation', labelKey: 'keep_navItem', keys: 'Ctrl + o / p' },
  { group: 'navigation', labelKey: 'keep_moveItem', keys: 'Ctrl + Shift + o / p' },
  { group: 'application', labelKey: 'keep_composeNote', keys: 'c' },
  { group: 'application', labelKey: 'keep_composeList', keys: 'l' },
  { group: 'application', labelKey: 'keep_search', keys: '/' },
  { group: 'application', labelKey: 'keep_selectAll', keys: 'Ctrl + a' },
  { group: 'application', labelKey: 'keep_help', keys: '?, Ctrl + /' },
  { group: 'application', labelKey: 'keep_feedback', keys: '@' },
  { group: 'actions', labelKey: 'keep_archive', keys: 'e' },
  { group: 'actions', labelKey: 'keep_trash', keys: '#' },
  { group: 'actions', labelKey: 'keep_pin', keys: 'f' },
  { group: 'actions', labelKey: 'keep_select', keys: 'x' },
  { group: 'actions', labelKey: 'keep_toggleView', keys: 'Ctrl + g' },
  { group: 'editor', labelKey: 'keep_finish', keys: 'Esc' },
  { group: 'editor', labelKey: 'keep_finish', keys: 'Ctrl + Enter' },
  { group: 'editor', labelKey: 'keep_toggleCheckboxes', keys: 'Ctrl + Shift + 8 / 9' },
  { group: 'editor', labelKey: 'keep_indent', keys: 'Ctrl + ] / [' },
  { group: 'editor', labelKey: 'keep_bold', keys: 'Ctrl + b' },
  { group: 'editor', labelKey: 'keep_italic', keys: 'Ctrl + i' },
  { group: 'editor', labelKey: 'keep_underline', keys: 'Ctrl + u' },
  { group: 'editor', labelKey: 'keep_normalText', keys: 'Ctrl + Alt + 0' },
  { group: 'editor', labelKey: 'keep_heading1', keys: 'Ctrl + Alt + 1' },
  { group: 'editor', labelKey: 'keep_heading2', keys: 'Ctrl + Alt + 2' },
  { group: 'editor', labelKey: 'keep_clearFormatting', keys: 'Ctrl + \\' },
  { group: 'editor', labelKey: 'keep_focusToolbar', keys: 'Alt + F10, Ctrl + Alt + t' },
];

const GROUPS: Group[] = ['navigation', 'application', 'actions', 'editor'];

/** Registry entries Keep's list already covers; the rest are OpenKeep extras. */
const KEEP_COVERED = new Set([
  'nav-next-note',
  'nav-prev-note',
  'move-note-down',
  'move-note-up',
  'compose-note',
  'compose-list',
  'search',
  'select-all',
  'help',
  'toggle-view',
  'archive',
  'trash',
  'pin',
  'select',
  'close-editor',
  'save-close-editor',
  'toggle-checkboxes',
  'indent-item',
  'outdent-item',
  'bold',
  'italic',
  'underline',
]);

const EMPTY_DIALOG_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};

/**
 * Keep's keyboard-shortcuts dialog (gear menu, `?` or Ctrl+/): 685×600 with
 * a close cross, sections in Google Sans 15 bold and ruled rows, the keys in
 * bold on the right. With OpenKeep extras a last section lists the extras'
 * own keys.
 */
export function ShortcutsDialog() {
  const { t } = useTranslation('shortcuts');
  // Keep sizes the dialog to its table and lands it on a half pixel.
  const snapToHalfPixel = useHalfPixelSnap();
  const extras = useExtras();
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);

  useKeyScope('dialog', EMPTY_DIALOG_BINDINGS, activeDialog === 'shortcuts');
  if (activeDialog !== 'shortcuts') return null;

  const extraRows = extras ? SHORTCUTS.filter((s) => !KEEP_COVERED.has(s.id)) : [];
  const rowClass = 'border-(--k-shortcut-rule) border-b';
  // Keep opens later sections 15px further down than the first.
  const sectionClass = (first: boolean) =>
    `px-0 pb-[7.5px] text-left font-bold font-display text-(--k-shortcut-title) text-[15px] leading-[normal] ${first ? 'pt-[15px]' : 'pt-[30px]'}`;
  const labelClass =
    'w-[60%] py-[9.45px] font-display text-(--k-shortcut-label) text-[13.5px] leading-[normal]';
  const keysClass =
    'py-[9.45px] pr-[40.5px] pl-[67.5px] font-bold font-display text-(--k-shortcut-keys) text-[13.5px] leading-[normal] whitespace-pre';

  return (
    <Dialog.Root open onOpenChange={(o) => !o && setActiveDialog(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={snapToHalfPixel}
          className="fixed inset-x-0 top-[max(16px,calc((100%-600px)/2))] z-50 mx-auto flex h-[min(600px,calc(100%-32px))] w-max max-w-[calc(100%-32px)] flex-col rounded-lg bg-(--k-dialog-bg) py-[25px] shadow-(--elevation-3) outline-none"
        >
          <Dialog.Close
            aria-label={t('common:close')}
            data-tooltip={t('common:close')}
            className="absolute top-[15px] right-4 flex h-[26px] w-[26px] items-center justify-center rounded-full border border-transparent text-(--k-shortcut-close) outline-none hover:bg-(--k-hover) focus-visible:bg-(--k-hover)"
          >
            <Icon svg={closeSvg} size={18} />
          </Dialog.Close>
          <Dialog.Title className="px-[25px] pb-[18px] font-bold font-display text-(--k-shortcut-title) text-[18px] leading-[22px]">
            {t('title')}
          </Dialog.Title>
          <div className="min-h-0 flex-1 overflow-y-auto px-[25px]">
            <table className="w-full border-collapse">
              {GROUPS.map((group, i) => (
                <tbody key={group}>
                  <tr>
                    <th colSpan={2} scope="colgroup" className={sectionClass(i === 0)}>
                      {t(`keep_group_${group}`)}
                    </th>
                  </tr>
                  {KEEP_ROWS.filter((r) => r.group === group).map((r) => (
                    <tr key={`${r.labelKey}-${r.keys}`} className={rowClass}>
                      <td className={labelClass}>{t(r.labelKey)}</td>
                      <td className={keysClass}>{r.keys}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
              {extraRows.length > 0 && (
                <tbody>
                  <tr>
                    <th colSpan={2} scope="colgroup" className={sectionClass(false)}>
                      {t('group_extras')}
                    </th>
                  </tr>
                  {extraRows.map((s) => (
                    <tr key={s.id} className={rowClass}>
                      <td className={labelClass}>{t(s.labelKey)}</td>
                      <td className={keysClass}>{s.display}</td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
