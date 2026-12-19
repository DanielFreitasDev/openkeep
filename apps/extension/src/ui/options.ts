import { createClient } from '../lib/api';
import { ClipError } from '../lib/errors';
import { clearSettings, loadState, saveSettings } from '../lib/settings';
import { looksLikeToken, originPattern, parseInstanceUrl } from '../lib/url';
import { el, showBanner } from './dom';

const form = el<HTMLFormElement>('form');
const originInput = el<HTMLInputElement>('origin');
const tokenInput = el<HTMLInputElement>('token');
const toggleToken = el<HTMLButtonElement>('toggle-token');
const saveButton = el<HTMLButtonElement>('save');
const disconnectButton = el<HTMLButtonElement>('disconnect');
const status = el('status');
const shortcuts = el('shortcuts');

async function renderShortcuts(): Promise<void> {
  shortcuts.replaceChildren();
  for (const command of await chrome.commands.getAll()) {
    if (!command.description) continue;
    const li = document.createElement('li');
    const key = document.createElement('kbd');
    key.textContent = command.shortcut || 'not set';
    li.append(`${command.description}: `, key);
    shortcuts.append(li);
  }
}

async function fill(): Promise<void> {
  const { settings } = await loadState();
  if (settings) {
    originInput.value = settings.origin;
    tokenInput.value = settings.token;
  }
  disconnectButton.hidden = !settings;
}

toggleToken.addEventListener('click', () => {
  const show = tokenInput.type === 'password';
  tokenInput.type = show ? 'text' : 'password';
  toggleToken.textContent = show ? 'Hide' : 'Show';
  toggleToken.setAttribute('aria-pressed', String(show));
});

async function connect(): Promise<void> {
  const parsed = parseInstanceUrl(originInput.value);
  if (!parsed.ok) {
    showBanner(status, 'error', parsed.error);
    originInput.focus();
    return;
  }
  const token = tokenInput.value.trim();
  if (!looksLikeToken(token)) {
    showBanner(
      status,
      'error',
      'The token must start with okp_. Create one in OpenKeep (account menu → API tokens).',
    );
    tokenInput.focus();
    return;
  }

  const { settings: previous } = await loadState();
  const pattern = originPattern(parsed.origin);
  // Straight from the click: `permissions.request` needs the user gesture, and
  // it is what limits the extension to this one address.
  const hadAccess = await chrome.permissions.contains({ origins: [pattern] });
  if (!hadAccess) {
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (!granted) {
      showBanner(
        status,
        'error',
        `Access to ${new URL(parsed.origin).host} was not granted, so the extension cannot reach your instance. Save again and allow it.`,
      );
      return;
    }
  }

  try {
    await createClient({ origin: parsed.origin, token }).verify();
  } catch (err) {
    // Do not leave a permission behind for an address that did not work out.
    if (!hadAccess && previous?.origin !== parsed.origin) {
      await chrome.permissions.remove({ origins: [pattern] }).catch(() => undefined);
    }
    throw err;
  }

  await saveSettings({ origin: parsed.origin, token });
  if (previous && previous.origin !== parsed.origin) {
    await chrome.permissions
      .remove({ origins: [originPattern(previous.origin)] })
      .catch(() => undefined);
  }
  originInput.value = parsed.origin;
  disconnectButton.hidden = false;
  showBanner(
    status,
    'ok',
    `Connected to ${new URL(parsed.origin).host}. You can now save pages from the toolbar button, the right-click menu or the keyboard shortcut.`,
  );
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  status.hidden = true;
  connect()
    .catch((err: unknown) => {
      showBanner(
        status,
        'error',
        err instanceof ClipError ? err.message : 'Something went wrong while connecting.',
      );
    })
    .finally(() => {
      saveButton.disabled = false;
    });
});

disconnectButton.addEventListener('click', () => {
  void (async () => {
    const { settings } = await loadState();
    await clearSettings();
    if (settings) {
      await chrome.permissions
        .remove({ origins: [originPattern(settings.origin)] })
        .catch(() => undefined);
    }
    originInput.value = '';
    tokenInput.value = '';
    disconnectButton.hidden = true;
    showBanner(status, 'ok', 'Disconnected. The token was removed from this browser.');
  })();
});

void fill();
void renderShortcuts();
