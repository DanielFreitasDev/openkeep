export interface PageInfo {
  title: string;
  url: string;
  selection: string;
}

/**
 * Runs inside the page (injected with `chrome.scripting`), so it must not
 * reference anything outside its own body.
 */
export function readPageInPage(): { title: string; url: string; selection: string } {
  let selection = window.getSelection()?.toString() ?? '';
  if (selection.trim() === '') {
    // Text selected inside a field is not part of the document selection everywhere.
    const el = document.activeElement;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      try {
        selection = el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
      } catch {
        // Inputs of type email/number refuse selection access.
      }
    }
  }
  return { title: document.title, url: location.href, selection };
}

/**
 * Reads the tab's title, address and selected text. Needs `activeTab` (the
 * user just clicked our button, menu item or shortcut) — on pages the browser
 * keeps scripts out of (its own settings pages, the web store) it fails, and
 * the caller falls back to what the tab object knows.
 */
export async function readPage(tab: chrome.tabs.Tab): Promise<PageInfo> {
  const fallback: PageInfo = { title: tab.title ?? '', url: tab.url ?? '', selection: '' };
  if (tab.id === undefined) return fallback;
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: readPageInPage,
    });
    const top = results.find((r) => r.frameId === 0)?.result;
    const selection =
      results.map((r) => r.result?.selection ?? '').find((s) => s.trim() !== '') ?? '';
    return {
      title: top?.title ?? fallback.title,
      url: top?.url ?? fallback.url,
      selection,
    };
  } catch {
    return fallback;
  }
}
