import type { ImageSaveResult, SaveResult } from './clip';
import { saveClip, saveImageClip } from './clip';
import { ClipError } from './errors';
import { loadImage } from './image';
import { readPage } from './page';
import { showToast, type ToastArgs } from './toast';

export const MENU_SAVE_SELECTION = 'save-selection';
export const MENU_SAVE_IMAGE = 'save-image';
export const MENU_NEW_BLANK_NOTE = 'new-blank-note';
/** The popup page, and the same page in "blank note" mode (no page is read or linked). */
export const POPUP_PAGE = 'popup.html';
export const BLANK_POPUP_PAGE = 'popup.html?blank=1';

/** The items the extension registers, mirroring Chrome's Keep extension (Help Center 3003125). */
export const MENU_ITEMS: chrome.contextMenus.CreateProperties[] = [
  { id: MENU_SAVE_IMAGE, title: 'Save image to OpenKeep', contexts: ['image'] },
  { id: MENU_SAVE_SELECTION, title: 'Save selection to OpenKeep', contexts: ['selection'] },
  // On the toolbar icon's own right-click menu.
  { id: MENU_NEW_BLANK_NOTE, title: 'New blank note', contexts: ['action'] },
];
export const COMMAND_SAVE_PAGE = 'save-page';

/** What the person sees after a save that did not start from the popup. */
async function notify(tabId: number | undefined, toast: ToastArgs, badge: string): Promise<void> {
  if (tabId === undefined) return;
  // The badge is per tab, so it clears itself when the tab navigates.
  await chrome.action.setBadgeText({ tabId, text: badge }).catch(() => undefined);
  await chrome.action
    .setBadgeBackgroundColor({ tabId, color: badge === '✓' ? '#188038' : '#d93025' })
    .catch(() => undefined);
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: showToast,
      args: [{ ...toast, open: __E2E__ }],
    });
  } catch {
    // Pages the browser keeps scripts out of: the badge still tells the story.
  }
}

export async function reportSuccess(tabId: number | undefined, result: SaveResult): Promise<void> {
  const message = result.labelWarning ?? 'Saved to OpenKeep.';
  await notify(tabId, { message, href: result.noteUrl, error: result.labelWarning !== null }, '✓');
}

export async function reportFailure(tabId: number | undefined, err: unknown): Promise<void> {
  const message =
    err instanceof ClipError ? err.message : 'Something went wrong while saving to OpenKeep.';
  await notify(tabId, { message: `OpenKeep: ${message}`, error: true }, '!');
}

/** Context menu → "Save selection to OpenKeep". */
export async function saveSelectionFromMenu(
  info: chrome.contextMenus.OnClickData,
  tab: chrome.tabs.Tab | undefined,
): Promise<SaveResult | null> {
  if (info.menuItemId !== MENU_SAVE_SELECTION || !tab) return null;
  try {
    const page = await readPage(tab);
    // The menu knows the selection even where the page refuses our script.
    const selection = page.selection.trim() !== '' ? page.selection : (info.selectionText ?? '');
    const result = await saveClip({ ...page, url: page.url || info.pageUrl || '', selection });
    await reportSuccess(tab.id, result);
    return result;
  } catch (err) {
    await reportFailure(tab.id, err);
    return null;
  }
}

/** What the notice says after an image save: all good, or what is missing. */
export async function reportImageSuccess(
  tabId: number | undefined,
  result: ImageSaveResult,
): Promise<void> {
  const warning = result.imageWarning ?? result.labelWarning;
  await notify(
    tabId,
    {
      message: warning ?? 'Image saved to OpenKeep.',
      href: result.noteUrl,
      error: warning !== null,
    },
    '✓',
  );
}

/** Context menu → "Save image to OpenKeep": a note with the page link and the image attached. */
export async function saveImageFromMenu(
  info: chrome.contextMenus.OnClickData,
  tab: chrome.tabs.Tab | undefined,
): Promise<ImageSaveResult | null> {
  if (info.menuItemId !== MENU_SAVE_IMAGE || !tab) return null;
  try {
    const imageUrl = info.srcUrl ?? '';
    if (imageUrl === '') throw new ClipError('unexpected', 'The browser did not say which image.');
    const page = await readPage(tab);
    const result = await saveImageClip(
      { title: page.title, url: page.url || info.pageUrl || '', imageUrl },
      () => loadImage({ url: imageUrl, tabId: tab.id, frameId: info.frameId }),
    );
    await reportImageSuccess(tab.id, result);
    return result;
  } catch (err) {
    await reportFailure(tab.id, err);
    return null;
  }
}

/**
 * Toolbar icon's right-click menu → "New blank note": opens the popup in
 * blank mode, so nothing exists until the person saves. Where the browser can
 * open the toolbar popup from code it does; otherwise a small popup window
 * shows the same page.
 */
export async function openBlankNote(tab: chrome.tabs.Tab | undefined): Promise<'popup' | 'window'> {
  const tabId = tab?.id;
  const setPopup = (popup: string) =>
    chrome.action.setPopup(tabId === undefined ? { popup } : { tabId, popup });
  if (typeof chrome.action.openPopup === 'function') {
    try {
      // Only for this tab and only for this opening; put back at once.
      await setPopup(BLANK_POPUP_PAGE);
      await chrome.action.openPopup(
        tab?.windowId === undefined ? undefined : { windowId: tab.windowId },
      );
      return 'popup';
    } catch {
      // No window to attach to, or the browser refused: use a window.
    } finally {
      await setPopup(POPUP_PAGE).catch(() => undefined);
    }
  }
  await chrome.windows.create({
    url: chrome.runtime.getURL(BLANK_POPUP_PAGE),
    type: 'popup',
    width: 420,
    height: 640,
  });
  return 'window';
}

export async function newBlankNoteFromMenu(
  info: chrome.contextMenus.OnClickData,
  tab: chrome.tabs.Tab | undefined,
): Promise<'popup' | 'window' | null> {
  if (info.menuItemId !== MENU_NEW_BLANK_NOTE) return null;
  try {
    return await openBlankNote(tab);
  } catch (err) {
    await reportFailure(tab?.id, err);
    return null;
  }
}

/** Every context-menu click lands here; each handler ignores the items that are not its own. */
export async function handleMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab: chrome.tabs.Tab | undefined,
): Promise<void> {
  await saveSelectionFromMenu(info, tab);
  await saveImageFromMenu(info, tab);
  await newBlankNoteFromMenu(info, tab);
}

/** Keyboard shortcut → save the page, with whatever is selected. */
export async function savePageFromCommand(
  command: string,
  tab: chrome.tabs.Tab | undefined,
): Promise<SaveResult | null> {
  if (command !== COMMAND_SAVE_PAGE || !tab) return null;
  try {
    const result = await saveClip(await readPage(tab));
    await reportSuccess(tab.id, result);
    return result;
  } catch (err) {
    await reportFailure(tab.id, err);
    return null;
  }
}
