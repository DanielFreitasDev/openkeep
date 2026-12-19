import {
  COMMAND_SAVE_PAGE,
  handleMenuClick,
  MENU_ITEMS,
  MENU_NEW_BLANK_NOTE,
  MENU_SAVE_IMAGE,
  MENU_SAVE_SELECTION,
  newBlankNoteFromMenu,
  saveImageFromMenu,
  savePageFromCommand,
  saveSelectionFromMenu,
} from './lib/actions';
import { restrictStorageToTrustedContexts } from './lib/settings';

chrome.runtime.onInstalled.addListener(() => {
  // Menus persist across restarts of the worker; (re)create them on install and update.
  chrome.contextMenus.removeAll(() => {
    for (const item of MENU_ITEMS) chrome.contextMenus.create(item);
  });
  void restrictStorageToTrustedContexts();
});

chrome.runtime.onStartup.addListener(() => {
  void restrictStorageToTrustedContexts();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleMenuClick(info, tab);
});

chrome.commands.onCommand.addListener((command, tab) => {
  void savePageFromCommand(command, tab);
});

// Only the end-to-end build exposes the handlers: Playwright cannot drive the
// browser's native menu or shortcut, so it calls what those would call.
if (__E2E__) {
  Object.assign(globalThis, {
    __openkeepTest: {
      menuClick: (info: chrome.contextMenus.OnClickData, tab: chrome.tabs.Tab) =>
        saveSelectionFromMenu({ ...info, menuItemId: MENU_SAVE_SELECTION }, tab),
      imageClick: (info: chrome.contextMenus.OnClickData, tab: chrome.tabs.Tab) =>
        saveImageFromMenu({ ...info, menuItemId: MENU_SAVE_IMAGE }, tab),
      blankNoteClick: (info: chrome.contextMenus.OnClickData, tab: chrome.tabs.Tab) =>
        newBlankNoteFromMenu({ ...info, menuItemId: MENU_NEW_BLANK_NOTE }, tab),
      menus: () => MENU_ITEMS,
      command: (tab: chrome.tabs.Tab) => savePageFromCommand(COMMAND_SAVE_PAGE, tab),
    },
  });
}
