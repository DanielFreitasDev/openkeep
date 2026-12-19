import {
  COMMAND_SAVE_PAGE,
  MENU_SAVE_SELECTION,
  savePageFromCommand,
  saveSelectionFromMenu,
} from './lib/actions';
import { restrictStorageToTrustedContexts } from './lib/settings';

chrome.runtime.onInstalled.addListener(() => {
  // Menus persist across restarts of the worker; (re)create them on install and update.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_SAVE_SELECTION,
      title: 'Save selection to OpenKeep',
      contexts: ['selection'],
    });
  });
  void restrictStorageToTrustedContexts();
});

chrome.runtime.onStartup.addListener(() => {
  void restrictStorageToTrustedContexts();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void saveSelectionFromMenu(info, tab);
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
      command: (tab: chrome.tabs.Tab) => savePageFromCommand(COMMAND_SAVE_PAGE, tab),
    },
  });
}
