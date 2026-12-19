/** Typed `getElementById` that fails loudly when the page and the script drift apart. */
export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id} in the page`);
  return node as T;
}

/** Shows a message in a banner element (`textContent` only: titles come from web pages). */
export function showBanner(banner: HTMLElement, kind: 'error' | 'ok', message: string): void {
  banner.className = `banner ${kind}`;
  banner.hidden = false;
  const text = banner.querySelector('[data-text]');
  if (text) text.textContent = message;
  else banner.textContent = message;
}
