import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COMMAND_SAVE_PAGE,
  MENU_SAVE_SELECTION,
  savePageFromCommand,
  saveSelectionFromMenu,
} from '../src/lib/actions';
import { ClipError } from '../src/lib/errors';
import { installChrome } from './chrome';

vi.mock('../src/lib/clip', () => ({ saveClip: vi.fn() }));
const { saveClip } = await import('../src/lib/clip');
const saveClipMock = vi.mocked(saveClip);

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
