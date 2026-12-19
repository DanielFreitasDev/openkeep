/**
 * The extension manifest, one source for every target.
 *
 * Chromium (Chrome, Edge, Brave, Opera…) runs the background code as a
 * service worker; Firefox has no extension service workers and runs it as an
 * event page (`background.scripts`). Everything else is shared.
 */

/** Permissions and what each is for — repeated in docs/EXTENSION.md. */
export const PERMISSIONS = ['activeTab', 'contextMenus', 'scripting', 'storage'];

/** The only host access the extension can ever hold, and only after the user grants it. */
export const OPTIONAL_HOST_PERMISSIONS = ['https://*/*', 'http://*/*'];

/**
 * @param {{ target: 'chromium' | 'firefox'; version: string; e2eHosts?: string[] }} options
 *   `e2eHosts` is for the end-to-end build only: Playwright cannot click the
 *   browser's permission prompt, so the test instance's origin is granted up
 *   front. Release builds never pass it.
 */
export function buildManifest({ target, version, e2eHosts = [] }) {
  const manifest = {
    manifest_version: 3,
    name: 'Save to OpenKeep',
    short_name: 'OpenKeep',
    version,
    description:
      'Save the page you are reading, or the text you selected, as a note in your own OpenKeep instance.',
    icons: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
    action: {
      default_title: 'Save to OpenKeep',
      default_popup: 'popup.html',
      default_icon: { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' },
    },
    options_ui: { page: 'options.html', open_in_tab: true },
    permissions: [...PERMISSIONS],
    optional_host_permissions: [...OPTIONAL_HOST_PERMISSIONS],
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+O' },
        description: 'Open the Save to OpenKeep popup',
      },
      'save-page': {
        suggested_key: { default: 'Alt+Shift+K' },
        description: 'Save the current page (and selection) to OpenKeep',
      },
    },
  };
  if (e2eHosts.length > 0) manifest.host_permissions = e2eHosts;

  if (target === 'firefox') {
    manifest.background = { scripts: ['background.js'] };
    manifest.browser_specific_settings = {
      gecko: {
        id: '{3f6c1a3e-6a0b-4a3a-9f55-0c0d6c2f7a11}',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      // `data_collection_permissions` reached Firefox for Android in 142.
      gecko_android: { strict_min_version: '142.0' },
    };
  } else {
    manifest.minimum_chrome_version = '116';
    manifest.background = { service_worker: 'background.js' };
  }
  return manifest;
}
