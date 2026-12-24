import { Dialog } from '@base-ui/react/dialog';
import { SHORTCUTS } from '@openkeep/shared';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useHalfPixelSnap } from '../../hooks/use-half-pixel-snap.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { KEEP_SHORTCUT_GROUPS, KEEP_SHORTCUT_ROWS } from './keep-shortcuts.js';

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
 * bold on the right. A window it does not fit gives it all of its width, and
 * the rows wrap. With OpenKeep extras a last section lists the extras' own
 * keys.
 */
export function ShortcutsDialog() {
  const { t } = useTranslation('shortcuts');
  // Keep sizes the dialog to its table and lands it on a half pixel.
  const popupRef = useRef<HTMLDivElement>(null);
  const snapToHalfPixel = useHalfPixelSnap(popupRef);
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
    'py-[9.45px] font-display text-(--k-shortcut-label) text-[13.5px] leading-[normal]';
  const keysClass =
    'py-[9.45px] pr-[40.5px] pl-[67.5px] font-bold font-display text-(--k-shortcut-keys) text-[13.5px] leading-[normal]';

  return (
    <Dialog.Root open onOpenChange={(o) => !o && setActiveDialog(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={snapToHalfPixel}
          // Keep starts on the dialog itself, not on its first button.
          initialFocus={popupRef}
          className="fixed inset-x-0 top-[max(16px,calc((100%-600px)/2))] z-50 mx-auto flex h-[min(600px,calc(100%-32px))] w-max max-w-full flex-col rounded-lg bg-(--k-dialog-bg) py-[25px] shadow-(--elevation-3) outline-none"
        >
          <Dialog.Close
            aria-label={t('common:close')}
            data-tooltip={t('common:close')}
            className="absolute top-[15px] right-[15px] flex h-[26px] w-[26px] items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint)"
          >
            <Icon svg={closeSvg} size={18} />
          </Dialog.Close>
          <Dialog.Title className="px-[25px] pb-[18px] font-bold font-display text-(--k-shortcut-title) text-[18px] leading-[22px]">
            {t('title')}
          </Dialog.Title>
          <div className="min-h-0 flex-1 overflow-y-auto px-[25px]">
            <table aria-label={t('keep_table')} className="w-full border-collapse">
              {KEEP_SHORTCUT_GROUPS.map((group, i) => (
                <tbody key={group}>
                  <tr>
                    <th colSpan={2} scope="colgroup" className={sectionClass(i === 0)}>
                      {t(`keep_group_${group}`)}
                    </th>
                  </tr>
                  {KEEP_SHORTCUT_ROWS.filter((r) => r.group === group).map((r) => (
                    <tr key={`${r.labelKey}-${r.keys}`} className={rowClass}>
                      <td className={labelClass}>{t(r.labelKey)}</td>
                      <td className={keysClass}>
                        <p className="sr-only">{t(r.descKey)}</p>
                        <span aria-hidden="true">{r.keys}</span>
                      </td>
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
