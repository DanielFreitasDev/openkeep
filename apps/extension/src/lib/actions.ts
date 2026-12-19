import type { SaveResult } from './clip';
import { saveClip } from './clip';
import { ClipError } from './errors';
import { readPage } from './page';
import { showToast, type ToastArgs } from './toast';

export const MENU_SAVE_SELECTION = 'save-selection';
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
