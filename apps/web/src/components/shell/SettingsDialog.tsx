import { Dialog } from '@base-ui/react/dialog';
import type { UserSettings } from '@openkeep/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import checkedSvg from '../../assets/icons/check-box.svg?raw';
import uncheckedSvg from '../../assets/icons/check-box-blank.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { patchSettings, settingsQuery } from '../../lib/queries.js';
import { announce } from '../../stores/announcer.js';
import { isDarkEffective, useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { Select } from '../Select.js';
import { dialogBlueButtonClass, dialogButtonClass } from '../text-button.js';
import { AiSection } from './AiSection.js';
import { CalendarFeedSection } from './CalendarFeedSection.js';
import { DeleteAllNotesSection } from './DeleteAllNotesSection.js';
import { ErrorReportsSection } from './ErrorReportsSection.js';
import { NoteProtectionSection } from './NoteProtectionSection.js';
import { StorageSection } from './StorageSection.js';

const EMPTY_DIALOG_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};

/** The boxes the dialog holds until "Save" (Keep applies nothing before it). */
interface Draft {
  addItemsToBottom: boolean;
  moveCheckedToBottom: boolean;
  richLinkPreviews: boolean;
  sharingEnabled: boolean;
  reflowNarrow: boolean;
  dark: boolean;
}

/**
 * Keep's Settings dialog, measured on keep.google.com: 300px, "Notes and
 * lists" and "Sharing" with Google Sans 12 rows and Material boxes, nothing
 * applied until "Save". OpenKeep's own sections (a theme that follows the
 * system, reminder times, protected notes, the AI opt-in when the instance has
 * a provider, the calendar feed, storage and the danger zone) appear under
 * them with OpenKeep extras on.
 */
export function SettingsDialog() {
  const { t } = useTranslation('settings');
  const activeDialog = useUiStore((s) => s.activeDialog);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const theme = useUiStore((s) => s.theme);
  const setTheme = useUiStore((s) => s.setTheme);
  const queryClient = useQueryClient();
  const { data: settings } = useQuery(settingsQuery);
  const extras = useExtras();
  const [draft, setDraft] = useState<Draft | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const patch = useMutation({
    mutationFn: patchSettings,
    onMutate: (p) => {
      queryClient.setQueryData(settingsQuery.queryKey, (old): UserSettings | undefined =>
        old ? { ...old, ...p } : undefined,
      );
    },
    onSuccess: (data) => queryClient.setQueryData(settingsQuery.queryKey, data),
  });

  const open = activeDialog === 'settings';
  useKeyScope('dialog', EMPTY_DIALOG_BINDINGS, open);

  // A fresh draft every time the dialog opens, from what is saved now.
  useEffect(() => {
    if (!open || !settings) {
      setDraft(null);
      return;
    }
    setDraft(
      (d) =>
        d ?? {
          addItemsToBottom: settings.addItemsToBottom,
          moveCheckedToBottom: settings.moveCheckedToBottom,
          richLinkPreviews: settings.richLinkPreviews,
          sharingEnabled: settings.sharingEnabled,
          reflowNarrow: settings.reflowNarrow,
          dark: isDarkEffective(theme),
        },
    );
  }, [open, settings, theme]);

  if (!open || !settings || !draft) return null;

  const close = () => setActiveDialog(null);
  const save = () => {
    const { dark, ...flags } = draft;
    const changed = Object.fromEntries(
      Object.entries(flags).filter(([k, v]) => settings[k as keyof typeof flags] !== v),
    );
    if (Object.keys(changed).length > 0) patch.mutate(changed);
    // With extras the theme has its own picker, which applies at once.
    if (!extras && dark !== isDarkEffective(theme)) setTheme(dark ? 'dark' : 'light');
    close();
    announce(t('saved'));
  };
  const flip = (key: keyof Draft) => () => setDraft((d) => (d ? { ...d, [key]: !d[key] } : d));

  const time = (key: 'reminderMorning' | 'reminderAfternoon' | 'reminderEvening') => (
    <input
      id={`settings-${key}`}
      type="time"
      value={settings[key]}
      onChange={(e) => {
        if (e.target.value) patch.mutate({ [key]: e.target.value });
      }}
      className="rounded border border-(--outline) bg-transparent px-2 py-1 text-on-surface text-sm"
    />
  );

  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-(--k-dialog-scrim)" />
        <Dialog.Popup
          ref={popupRef}
          // Keep starts on the dialog itself, not on its first box.
          initialFocus={popupRef}
          className={`fixed inset-0 z-50 m-auto h-fit max-h-[90vh] overflow-y-auto rounded-lg bg-(--k-dialog-bg) p-[15px] shadow-(--k-dialog-shadow) outline-none ${
            extras ? 'w-[min(92vw,440px)]' : 'w-[min(92vw,300px)]'
          }`}
        >
          <Dialog.Title className="text-center font-display text-on-surface text-[22px] leading-7">
            {t('title')}
          </Dialog.Title>

          <section className="mt-5">
            <h3 className={sectionClass}>{t('notesAndLists')}</h3>
            <KeepCheck
              label={t('addToBottom')}
              checked={draft.addItemsToBottom}
              onChange={flip('addItemsToBottom')}
            />
            <KeepCheck
              label={t('moveChecked')}
              checked={draft.moveCheckedToBottom}
              onChange={flip('moveCheckedToBottom')}
            />
            <KeepCheck
              label={t('richPreviews')}
              checked={draft.richLinkPreviews}
              onChange={flip('richLinkPreviews')}
            />
            {extras ? (
              <div className="mt-[15px] flex items-center justify-between font-display text-(--k-menu-text) text-xs tracking-[0.3px]">
                {t('themeLabel')}
                <Select
                  value={theme}
                  options={[
                    { value: 'system', label: t('themeSystem') },
                    { value: 'light', label: t('themeLight') },
                    { value: 'dark', label: t('themeDark') },
                  ]}
                  label={t('themeLabel')}
                  size="md"
                  className="flex-none"
                  onChange={setTheme}
                />
              </div>
            ) : (
              <KeepCheck
                label={t('shell:enableDarkTheme')}
                checked={draft.dark}
                onChange={flip('dark')}
              />
            )}
          </section>

          {extras && (
            <section className="mt-5">
              <h3 className={sectionClass}>{t('reminderDefaults')}</h3>
              <div className="flex flex-col gap-2 py-2">
                <label
                  htmlFor="settings-reminderMorning"
                  className="flex items-center justify-between text-on-surface text-sm"
                >
                  {t('morning')} {time('reminderMorning')}
                </label>
                <label
                  htmlFor="settings-reminderAfternoon"
                  className="flex items-center justify-between text-on-surface text-sm"
                >
                  {t('afternoon')} {time('reminderAfternoon')}
                </label>
                <label
                  htmlFor="settings-reminderEvening"
                  className="flex items-center justify-between text-on-surface text-sm"
                >
                  {t('evening')} {time('reminderEvening')}
                </label>
              </div>
            </section>
          )}

          <section className="mt-[20px]">
            <h3 className={sectionClass}>{t('sharing')}</h3>
            <KeepCheck
              label={t('enableSharing')}
              checked={draft.sharingEnabled}
              onChange={flip('sharingEnabled')}
            />
          </section>

          {/* Accessibility is not an extra: it shows with extras on or off. */}
          <section className="mt-[20px]">
            <h3 className={sectionClass}>{t('accessibility')}</h3>
            <KeepCheck
              label={t('reflowNarrow')}
              description={t('reflowNarrowHint')}
              checked={draft.reflowNarrow}
              onChange={flip('reflowNarrow')}
            />
          </section>

          {extras && (
            <>
              <NoteProtectionSection />
              <AiSection />
              <CalendarFeedSection />
              <StorageSection />
              <ErrorReportsSection />
              <DeleteAllNotesSection />
            </>
          )}

          <div className="mt-[30px] flex justify-end">
            <button type="button" className={dialogButtonClass} onClick={close}>
              {t('common:cancel')}
            </button>
            <button type="button" className={dialogBlueButtonClass} onClick={save}>
              {t('common:save')}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const sectionClass =
  'pt-[10px] font-display font-medium text-[14px] text-primary leading-5 tracking-[0.25px]';

/** Keep's settings row: a Google Sans 12 label and an 18px Material box at 54%. */
function KeepCheck({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  /** Help text under the row, announced with it (OpenKeep's own rows; Keep's have none). */
  description?: string;
  checked: boolean;
  onChange: () => void;
}) {
  const descriptionId = useId();
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the row is Keep's role=checkbox, label and Material box in one target */}
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-describedby={description ? descriptionId : undefined}
        onClick={onChange}
        className="group mt-[15px] flex h-[18px] w-full items-center justify-between text-left outline-none"
      >
        <span className="font-display text-(--k-menu-text) text-xs leading-4 tracking-[0.3px]">
          {label}
        </span>
        {/* On Keep the box with the focus only darkens; the frame is the one
            its checkboxes in a note have (WCAG 2.4.7). */}
        <span className="flex h-[18px] w-[18px] flex-none rounded-[2px] text-(--k-glyph) opacity-54 outline-(--k-focus-frame) outline-offset-2 hover:opacity-87 group-focus-visible:outline-2 group-focus:opacity-87">
          <Icon svg={checked ? checkedSvg : uncheckedSvg} size={18} />
        </span>
      </button>
      {description && (
        <p
          id={descriptionId}
          className="mt-1 pr-6 font-display text-on-surface-variant text-xs leading-4 tracking-[0.3px]"
        >
          {description}
        </p>
      )}
    </>
  );
}
