import { Menu } from '@base-ui/react/menu';
import { useTranslation } from 'react-i18next';
import settingsSvg from '../../assets/icons/settings.svg?raw';
import { APP_DOWNLOADS_URL, FEEDBACK_URL, HELP_URL } from '../../lib/links.js';
import { announce } from '../../stores/announcer.js';
import { isDarkEffective, useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { headerButtonClass } from '../IconButton.js';
import { keepMenuItemClass, keepMenuPopupClass } from '../menu-styles.js';

/** Keep's Help opens its help center; ours is the project documentation. */
/** Keep links its store apps; OpenKeep installs as a PWA from the browser. */

export function SettingsMenu() {
  const { t } = useTranslation('shell');
  const theme = useUiStore((s) => s.theme);
  const toggleDarkTheme = useUiStore((s) => s.toggleDarkTheme);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const dark = isDarkEffective(theme);

  // Keep's gear menu, item for item. OpenKeep's own entries (import/export,
  // tokens, webhooks, administration) live in the account menu instead.
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={t('settingsMenu')}
        data-tooltip={t('settingsMenu')}
        className={headerButtonClass}
        style={{ width: 48, height: 48 }}
      >
        <Icon svg={settingsSvg} size={24} />
      </Menu.Trigger>
      <Menu.Portal>
        {/* Keep opens the menu from the gear's left edge; near the window's
            edge it slides over the few pixels it needs instead of flipping
            to the other side of the gear. */}
        <Menu.Positioner
          className="z-50"
          sideOffset={0}
          align="start"
          collisionPadding={0}
          // Where the menu does not fit from the gear's left edge, Keep hangs it
          // from the right one.
          collisionAvoidance={{ align: 'flip' }}
        >
          <Menu.Popup className={keepMenuPopupClass}>
            <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('settings')}>
              {t('settings')}
            </Menu.Item>
            <Menu.Item
              className={keepMenuItemClass}
              onClick={() => {
                toggleDarkTheme();
                announce(t(dark ? 'darkThemeDisabled' : 'darkThemeEnabled'));
              }}
            >
              {dark ? t('disableDarkTheme') : t('enableDarkTheme')}
            </Menu.Item>
            <Menu.Item
              className={keepMenuItemClass}
              render={<a href={FEEDBACK_URL} target="_blank" rel="noreferrer" />}
            >
              {t('sendFeedback')}
            </Menu.Item>
            <Menu.Item
              className={keepMenuItemClass}
              render={<a href={HELP_URL} target="_blank" rel="noreferrer" />}
            >
              {t('help')}
            </Menu.Item>
            <Menu.Item
              className={keepMenuItemClass}
              render={<a href={APP_DOWNLOADS_URL} target="_blank" rel="noreferrer" />}
            >
              {t('appDownloads')}
            </Menu.Item>
            <Menu.Item className={keepMenuItemClass} onClick={() => setActiveDialog('shortcuts')}>
              {t('keyboardShortcuts')}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
