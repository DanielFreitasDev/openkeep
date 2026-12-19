import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildManifest } from '../scripts/manifest.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  version: string;
};

describe('manifest', () => {
  const chromium = buildManifest({ target: 'chromium', version: pkg.version });
  const firefox = buildManifest({ target: 'firefox', version: pkg.version });

  it('asks for the least it can: no host access until the user grants an address', () => {
    expect(chromium.permissions).toEqual(['activeTab', 'contextMenus', 'scripting', 'storage']);
    expect(chromium.host_permissions).toBeUndefined();
    expect(chromium.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
    expect(chromium.content_scripts).toBeUndefined();
    expect(chromium.permissions).not.toContain('tabs');
    expect(chromium.permissions).not.toContain('<all_urls>');
  });

  it('declares the popup, the options page and both shortcuts', () => {
    expect(chromium.action.default_popup).toBe('popup.html');
    expect(chromium.options_ui.page).toBe('options.html');
    expect(Object.keys(chromium.commands)).toEqual(['_execute_action', 'save-page']);
    for (const command of Object.values(chromium.commands) as {
      suggested_key: { default: string };
    }[]) {
      expect(command.suggested_key.default).toMatch(/^(Ctrl|Alt)\+/);
    }
  });

  it('runs the background code as a service worker in Chromium and an event page in Firefox', () => {
    expect(chromium.background).toEqual({ service_worker: 'background.js' });
    expect(firefox.background).toEqual({ scripts: ['background.js'] });
    expect(firefox.browser_specific_settings.gecko.data_collection_permissions).toEqual({
      required: ['none'],
    });
  });

  it('follows the repository version', () => {
    expect(chromium.version).toBe(pkg.version);
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('only the end-to-end build holds host access up front', () => {
    const e2e = buildManifest({
      target: 'chromium',
      version: '1.0.0',
      e2eHosts: ['http://localhost/*'],
    });
    expect(e2e.host_permissions).toEqual(['http://localhost/*']);
  });
});

describe('build', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  function build() {
    const out = mkdtempSync(path.join(tmpdir(), 'openkeep-ext-build-'));
    dirs.push(out);
    execFileSync('node', [path.join(root, 'scripts/build.mjs'), `--out=${out}`], { stdio: 'pipe' });
    return out;
  }
  const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

  it('produces the same bytes every time and never points at an address of its own', () => {
    const first = build();
    const second = build();
    const zips = readdirSync(first)
      .filter((f) => f.endsWith('.zip'))
      .sort();
    expect(zips).toEqual([
      `openkeep-clipper-${pkg.version}-chromium.zip`,
      `openkeep-clipper-${pkg.version}-firefox.zip`,
    ]);
    for (const zip of zips)
      expect(digest(path.join(second, zip))).toBe(digest(path.join(first, zip)));

    // The bundle talks to the configured origin only: no http(s) URL is baked
    // into the code except the examples and documentation links shown to the user.
    const baked = [
      ...readFileSync(path.join(first, 'chromium/background.js'), 'utf8').matchAll(
        /https?:\/\/[^\s"'`)]+/g,
      ),
    ].map((m) => m[0]);
    expect(baked.filter((u) => !/example\.com|localhost|^https?:\/\/,?$/.test(u))).toEqual([]);
    expect(readFileSync(path.join(first, 'chromium/background.js'), 'utf8')).not.toContain(
      '__openkeepTest',
    );
  });
});
