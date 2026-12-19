import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BLANK_POPUP_PAGE,
  COMMAND_SAVE_PAGE,
  handleMenuClick,
  MENU_ITEMS,
  MENU_NEW_BLANK_NOTE,
  MENU_SAVE_IMAGE,
  MENU_SAVE_SELECTION,
  newBlankNoteFromMenu,
  POPUP_PAGE,
  saveImageFromMenu,
  savePageFromCommand,
  saveSelectionFromMenu,
} from '../src/lib/actions';
import { ClipError } from '../src/lib/errors';
import { installChrome } from './chrome';

vi.mock('../src/lib/clip', () => ({ saveClip: vi.fn(), saveImageClip: vi.fn() }));
const { saveClip, saveImageClip } = await import('../src/lib/clip');
const saveClipMock = vi.mocked(saveClip);
const saveImageClipMock = vi.mocked(saveImageClip);

vi.mock('../src/lib/image', () => ({ loadImage: vi.fn(async () => ({ name: 'loaded' })) }));
const { loadImage } = await import('../src/lib/image');

const tab = { id: 7, title: 'Tab title', url: 'https://e.com/page' } as chrome.tabs.Tab;
const saved = {
  noteId: 'n1',
  noteUrl: 'https://keep.example.com/?note=n1',
  title: 'Tab title',
  labelWarning: null,
  truncated: false,
};

function pageRead(selection: string, frameId = 0) {
  return [{ frameId, result: { title: 'Real title', url: 'https://e.com/page', selection } }];
}

let env: ReturnType<typeof installChrome>;
beforeEach(() => {
  saveClipMock.mockReset();
  saveImageClipMock.mockReset();
  env = installChrome();
});

function toastArgs() {
  const call = env.chrome.scripting.executeScript.mock.calls.at(-1) as unknown as [
    { args: [{ message: string; href?: string; error?: boolean }] },
  ];
  return call[0].args[0];
}

describe('context menu', () => {
  it('saves the selection with the page title and URL, then confirms with a link', async () => {
    saveClipMock.mockResolvedValue(saved);
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead('picked text'));
    const result = await saveSelectionFromMenu(
      {
        menuItemId: MENU_SAVE_SELECTION,
        selectionText: 'picked text',
        pageUrl: 'https://e.com/page',
      } as chrome.contextMenus.OnClickData,
      tab,
    );
    expect(result).toBe(saved);
    expect(saveClipMock).toHaveBeenCalledWith({
      title: 'Real title',
      url: 'https://e.com/page',
      selection: 'picked text',
    });
    expect(env.chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '✓' });
    expect(toastArgs()).toMatchObject({
      message: 'Saved to OpenKeep.',
      href: saved.noteUrl,
      error: false,
    });
  });

  it('falls back to the menu’s own selection on pages that refuse scripts', async () => {
    saveClipMock.mockResolvedValue(saved);
    env.chrome.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access this page'));
    await saveSelectionFromMenu(
      {
        menuItemId: MENU_SAVE_SELECTION,
        selectionText: 'from the menu',
      } as chrome.contextMenus.OnClickData,
      tab,
    );
    expect(saveClipMock).toHaveBeenCalledWith({
      title: 'Tab title',
      url: 'https://e.com/page',
      selection: 'from the menu',
    });
  });

  it('shows the error on the badge and in the page when the save fails', async () => {
    saveClipMock.mockRejectedValue(
      new ClipError('unauthorized', 'The instance did not accept the token'),
    );
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead('x'));
    const result = await saveSelectionFromMenu(
      { menuItemId: MENU_SAVE_SELECTION, selectionText: 'x' } as chrome.contextMenus.OnClickData,
      tab,
    );
    expect(result).toBeNull();
    expect(env.chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '!' });
    expect(toastArgs()).toMatchObject({
      message: 'OpenKeep: The instance did not accept the token',
      error: true,
    });
  });

  it('survives a page that accepts neither the read nor the toast', async () => {
    saveClipMock.mockResolvedValue(saved);
    env.chrome.scripting.executeScript.mockRejectedValue(new Error('Cannot access this page'));
    await expect(
      saveSelectionFromMenu(
        { menuItemId: MENU_SAVE_SELECTION, selectionText: 'x' } as chrome.contextMenus.OnClickData,
        tab,
      ),
    ).resolves.toBe(saved);
  });

  it('ignores other menu items and a missing tab', async () => {
    expect(
      await saveSelectionFromMenu({ menuItemId: 'other' } as chrome.contextMenus.OnClickData, tab),
    ).toBeNull();
    expect(
      await saveSelectionFromMenu(
        { menuItemId: MENU_SAVE_SELECTION } as chrome.contextMenus.OnClickData,
        undefined,
      ),
    ).toBeNull();
    expect(saveClipMock).not.toHaveBeenCalled();
  });
});

describe('keyboard shortcut', () => {
  it('saves the page, taking the selection from any frame', async () => {
    saveClipMock.mockResolvedValue(saved);
    env.chrome.scripting.executeScript.mockResolvedValueOnce([
      ...pageRead('', 0),
      ...pageRead('inside an iframe', 3),
    ]);
    await savePageFromCommand(COMMAND_SAVE_PAGE, tab);
    expect(saveClipMock).toHaveBeenCalledWith({
      title: 'Real title',
      url: 'https://e.com/page',
      selection: 'inside an iframe',
    });
  });

  it('reports the missing setup instead of failing silently', async () => {
    saveClipMock.mockRejectedValue(new ClipError('not_configured', 'OpenKeep is not set up yet.'));
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead(''));
    expect(await savePageFromCommand(COMMAND_SAVE_PAGE, tab)).toBeNull();
    expect(toastArgs()).toMatchObject({
      error: true,
      message: 'OpenKeep: OpenKeep is not set up yet.',
    });
  });

  it('turns an unexpected error into a generic message, never a stack trace', async () => {
    saveClipMock.mockRejectedValue(new Error('boom: secret internals'));
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead(''));
    await savePageFromCommand(COMMAND_SAVE_PAGE, tab);
    expect(toastArgs().message).toBe('OpenKeep: Something went wrong while saving to OpenKeep.');
  });

  it('ignores other commands', async () => {
    expect(await savePageFromCommand('_execute_action', tab)).toBeNull();
    expect(saveClipMock).not.toHaveBeenCalled();
  });
});

describe('menu registration', () => {
  it('mirrors Keep’s extension with OpenKeep’s name: image, selection, and a blank note on the icon', () => {
    expect(MENU_ITEMS).toEqual([
      { id: MENU_SAVE_IMAGE, title: 'Save image to OpenKeep', contexts: ['image'] },
      { id: MENU_SAVE_SELECTION, title: 'Save selection to OpenKeep', contexts: ['selection'] },
      { id: MENU_NEW_BLANK_NOTE, title: 'New blank note', contexts: ['action'] },
    ]);
  });
});

describe('image menu item', () => {
  const click = {
    menuItemId: MENU_SAVE_IMAGE,
    srcUrl: 'https://cdn.e.com/pic.png',
    pageUrl: 'https://e.com/page',
    frameId: 2,
  } as chrome.contextMenus.OnClickData;
  const savedImage = { ...saved, imageAttached: true, imageWarning: null };

  it('saves the page title and link with the image, reading the image from its frame', async () => {
    saveImageClipMock.mockResolvedValue(savedImage);
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead(''));
    const result = await saveImageFromMenu(click, tab);
    expect(result).toBe(savedImage);
    const [input, getImage] = saveImageClipMock.mock.calls[0] ?? [];
    expect(input).toEqual({
      title: 'Real title',
      url: 'https://e.com/page',
      imageUrl: 'https://cdn.e.com/pic.png',
    });
    await getImage?.();
    expect(loadImage).toHaveBeenCalledWith({
      url: 'https://cdn.e.com/pic.png',
      tabId: 7,
      frameId: 2,
    });
    expect(env.chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '✓' });
    expect(toastArgs()).toMatchObject({
      message: 'Image saved to OpenKeep.',
      href: saved.noteUrl,
      error: false,
    });
  });

  it('says so in the page notice when only the link could be saved', async () => {
    saveImageClipMock.mockResolvedValue({
      ...savedImage,
      imageAttached: false,
      imageWarning:
        'The image itself could not be saved (the website does not let the extension read it), so the note links to it instead.',
    });
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead(''));
    await saveImageFromMenu(click, tab);
    expect(toastArgs()).toMatchObject({
      message: expect.stringContaining('note links to it instead'),
      href: saved.noteUrl,
      error: true,
    });
  });

  it('reports a failed save instead of staying silent', async () => {
    saveImageClipMock.mockRejectedValue(
      new ClipError('network', 'Could not reach keep.example.com'),
    );
    env.chrome.scripting.executeScript.mockResolvedValueOnce(pageRead(''));
    expect(await saveImageFromMenu(click, tab)).toBeNull();
    expect(env.chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '!' });
    expect(toastArgs()).toMatchObject({ error: true });
  });

  it('ignores other items, and complains when the browser gives no image address', async () => {
    expect(
      await saveImageFromMenu({ menuItemId: 'x' } as chrome.contextMenus.OnClickData, tab),
    ).toBeNull();
    await saveImageFromMenu(
      { menuItemId: MENU_SAVE_IMAGE } as chrome.contextMenus.OnClickData,
      tab,
    );
    expect(saveImageClipMock).not.toHaveBeenCalled();
    expect(toastArgs()).toMatchObject({ error: true });
  });
});

describe('new blank note menu item', () => {
  const click = { menuItemId: MENU_NEW_BLANK_NOTE } as chrome.contextMenus.OnClickData;
  const blankTab = { ...tab, windowId: 3 } as chrome.tabs.Tab;

  function withAction(extra: Record<string, unknown>) {
    const action = {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setPopup: vi.fn(async (_details: unknown) => undefined),
      openPopup: undefined as ((opts?: unknown) => Promise<void>) | undefined,
      ...extra,
    };
    const windows = { create: vi.fn(async (_details: unknown) => ({})) };
    const installed = installChrome({
      action,
      windows,
      runtime: { getURL: (path: string) => `chrome-extension://abc/${path}` },
    });
    return { chrome: { action, windows, scripting: installed.chrome.scripting } };
  }

  it('opens the popup in blank mode, only for this tab, then puts the normal popup back', async () => {
    const openPopup = vi.fn(async () => undefined);
    const e = withAction({ openPopup });
    expect(await newBlankNoteFromMenu(click, blankTab)).toBe('popup');
    expect(e.chrome.action.setPopup.mock.calls).toEqual([
      [{ tabId: 7, popup: BLANK_POPUP_PAGE }],
      [{ tabId: 7, popup: POPUP_PAGE }],
    ]);
    expect(openPopup).toHaveBeenCalledWith({ windowId: 3 });
    // Nothing is saved or read: the note is made only when the person saves in the popup.
    expect(saveClipMock).not.toHaveBeenCalled();
    expect(e.chrome.scripting.executeScript).not.toHaveBeenCalled();
    expect(e.chrome.windows.create).not.toHaveBeenCalled();
  });

  it('opens a small popup window when the browser cannot open the toolbar popup', async () => {
    const e = withAction({
      openPopup: vi.fn(async () => {
        throw new Error('Could not find an active browser window.');
      }),
    });
    expect(await newBlankNoteFromMenu(click, blankTab)).toBe('window');
    expect(e.chrome.windows.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: `chrome-extension://abc/${BLANK_POPUP_PAGE}`, type: 'popup' }),
    );
    expect(e.chrome.action.setPopup).toHaveBeenLastCalledWith({ tabId: 7, popup: POPUP_PAGE });
  });

  it('uses the window where openPopup does not exist', async () => {
    const e = withAction({});
    expect(await newBlankNoteFromMenu(click, blankTab)).toBe('window');
    expect(e.chrome.action.setPopup).not.toHaveBeenCalled();
    expect(e.chrome.windows.create).toHaveBeenCalledTimes(1);
  });

  it('reports a failure to open anything, and ignores other items', async () => {
    const e = withAction({});
    e.chrome.windows.create.mockRejectedValueOnce(new Error('no window'));
    expect(await newBlankNoteFromMenu(click, blankTab)).toBeNull();
    expect(e.chrome.action.setBadgeText).toHaveBeenCalledWith({ tabId: 7, text: '!' });
    expect(
      await newBlankNoteFromMenu({ menuItemId: 'x' } as chrome.contextMenus.OnClickData, blankTab),
    ).toBeNull();
  });

  it('is routed by the menu dispatcher', async () => {
    const e = withAction({ openPopup: vi.fn(async () => undefined) });
    await handleMenuClick(click, blankTab);
    expect(e.chrome.action.openPopup).toHaveBeenCalledTimes(1);
    expect(saveClipMock).not.toHaveBeenCalled();
    expect(saveImageClipMock).not.toHaveBeenCalled();
  });
});
