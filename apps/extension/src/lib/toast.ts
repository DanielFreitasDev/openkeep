export interface ToastArgs {
  message: string;
  /** Where the link goes (the saved note). */
  href?: string;
  linkText?: string;
  error?: boolean;
  /** An open shadow root, so the end-to-end test can look inside. */
  open?: boolean;
}

/**
 * A small notice in the corner of the page, for the saves that start from the
 * context menu or the keyboard (the popup has its own UI). Injected with
 * `chrome.scripting`, so it must stay self-contained. The shadow root keeps
 * the page's CSS out and ours from leaking in.
 */
export function showToast(args: ToastArgs): void {
  const id = 'openkeep-clipper-toast';
  document.getElementById(id)?.remove();

  const host = document.createElement('div');
  host.id = id;
  const root = host.attachShadow({ mode: args.open ? 'open' : 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .toast { position: fixed; top: 16px; right: 16px; z-index: 2147483647; max-width: min(360px, calc(100vw - 32px));
      box-sizing: border-box; padding: 12px 14px; border-radius: 8px; display: flex; gap: 12px; align-items: flex-start;
      font: 14px/1.4 system-ui, sans-serif; color: #202124; background: #fff; border: 1px solid #dadce0;
      box-shadow: 0 4px 16px rgba(0,0,0,.25); }
    .toast.error { border-color: #d93025; }
    .body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    a { color: #1a73e8; font-weight: 500; }
    button { font: inherit; border: 0; background: none; cursor: pointer; color: #5f6368; padding: 0 4px; min-height: 24px; }
    @media (prefers-color-scheme: dark) {
      .toast { color: #e8eaed; background: #292a2d; border-color: #5f6368; }
      .toast.error { border-color: #f28b82; }
      a { color: #8ab4f8; }
      button { color: #bdc1c6; }
    }`;
  const box = document.createElement('div');
  box.className = args.error ? 'toast error' : 'toast';
  box.setAttribute('role', args.error ? 'alert' : 'status');
  const body = document.createElement('div');
  body.className = 'body';
  body.append(document.createTextNode(args.message));
  if (args.href) {
    body.append(document.createTextNode(' '));
    const a = document.createElement('a');
    a.href = args.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = args.linkText ?? 'Open note';
    body.append(a);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '✕';
  box.append(body, close);
  root.append(style, box);

  const remove = () => host.remove();
  close.addEventListener('click', remove);
  let timer = setTimeout(remove, args.error ? 12_000 : 8_000);
  box.addEventListener('mouseenter', () => clearTimeout(timer));
  box.addEventListener('mouseleave', () => {
    timer = setTimeout(remove, 4_000);
  });
  (document.body ?? document.documentElement).append(host);
}
