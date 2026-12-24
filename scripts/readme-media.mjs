// Run from the workspace root against a disposable instance. See docs/images/README.md.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [command, folder, port = '18760'] = process.argv.slice(2);
if (!folder || !/^\d+$/.test(port)) throw new Error('Expected COMMAND LAB_DIRECTORY [PORT]');
const lab = resolve(folder);
if (lab === process.cwd() || lab.startsWith(`${process.cwd()}/`)) {
  throw new Error('Keep captures and lab credentials outside the repository');
}
const output = resolve('docs/images');
const raw = (name) => join(lab, `${name}.png`);
const baseURL = `http://127.0.0.1:${port}`;
const requireFromE2e = createRequire(resolve('e2e/package.json'));
const market = 'Saturday market';
const photo = 'Blue hour';
const item = 'Lemons';

const notes = [
  [market, 'sand', 'Kitchen', [item, 'Fresh basil', 'Peaches', 'Sourdough', 'Sea salt']],
  [
    photo,
    'fog',
    'Studio',
    '<p><strong>Meet at the pier at 6.</strong></p><p>Try a long exposure as the ferry leaves. Take one shot from the steps and another from the bridge.</p>',
    'places',
  ],
  [
    'Print run',
    'blossom',
    'Studio',
    '<p>Pick up 30 prints on Friday. Leave two at the bookshop for Maya.</p>',
  ],
  ['On repeat', 'dusk', '', '<p>Clair de lune</p><p>Gymnopédie No. 1</p><p>Rêverie</p>', 'music'],
  ['Weekend bag', 'mint', 'Travel', ['Film camera', 'Spare roll', 'Rain jacket', 'Map']],
  [
    'Lemon cake',
    'default',
    'Kitchen',
    '<p>Fold the zest of two lemons into the batter. Bake at 180 °C for 35 minutes.</p>',
    'recipes',
  ],
  [
    'The night train',
    'clay',
    'Travel',
    '<p>Car 4, seats 21 and 22.</p><p>Meet under the station clock at 8.</p>',
    'travel',
  ],
  ['Colour studies', 'coral', 'Studio', '<p>Terracotta on linen</p><p>Indigo on rice paper</p>'],
  ['Book swap', 'sage', '', '<p>Bring a favourite novel and a handwritten bookmark.</p>'],
  ['Window garden', 'default', '', ['Mint', 'Thyme', 'Chives']],
  ['Sunday lunch', 'peach', 'Kitchen', '<p>Six places at the table. Find the blue bowls.</p>'],
  ['Postcards', 'storm', 'Travel', '<p>Send one from every town along the coast.</p>'],
];

async function seed(client) {
  const api = async (method, path, data) => {
    const response = await client.fetch(`/api/${path}`, {
      method,
      data,
      headers: { Origin: baseURL },
      maxRedirects: 0,
    });
    if (!response.ok()) throw new Error(`${method} ${path} failed with ${response.status()}`);
    return response;
  };
  if (
    (await (await api('GET', 'notes')).json()).length ||
    (await (await api('GET', 'labels')).json()).length
  ) {
    throw new Error('Use an empty lab account');
  }
  await api('PATCH', 'settings', {
    dismissedTips: [
      'dark-theme-promo',
      'drawing-space',
      'list-indent',
      'pin-notes',
      'quick-labels',
      'undo-redo',
    ],
  });
  const labels = new Map();
  for (const name of ['Kitchen', 'Studio', 'Travel']) {
    const label = await (await api('POST', 'labels', { name })).json();
    labels.set(name, label.id);
  }
  for (const [index, [title, color, label, body, background]] of [...notes.entries()].reverse()) {
    const content = Array.isArray(body)
      ? { type: 'list', items: body.map((text) => ({ text, checked: text === 'Sea salt' })) }
      : { bodyHtml: body };
    const note = await (
      await api('POST', 'notes', { title, color, background, pinned: index < 4, ...content })
    ).json();
    if (label) await api('PUT', `notes/${note.id}/labels/${labels.get(label)}`);
  }
}

async function capture(context) {
  const page = await context.newPage();
  await page.goto('/');
  const check = page.getByRole('checkbox', { name: item, exact: true });
  await check.waitFor();
  if (await check.isChecked()) throw new Error('Uncheck Lemons on the lab board first');
  async function shot(name) {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(450);
    await page.screenshot({ path: raw(name), animations: 'disabled' });
  }
  if (command === 'sync') {
    await shot('web-before');
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/items/'),
    );
    await check.click();
    if (!(await saved).ok()) throw new Error('Server rejected checklist edit');
    await shot('web-after');
    return;
  }
  await shot('web-grid');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('web-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  for (const [title, name] of [
    [photo, 'editor'],
    [market, 'list'],
  ]) {
    await page
      .getByRole('button', { name: title, exact: true })
      .click({ position: { x: 40, y: 24 } });
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await shot(`web-${name}`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }
}

async function browserTask() {
  const config = join(lab, 'account.json');
  const signup = command === 'seed' && !existsSync(config);
  if (signup) {
    mkdirSync(lab, { recursive: true, mode: 0o700 });
    const email = `lab-${randomBytes(6).toString('hex')}@example.com`;
    writeFileSync(config, JSON.stringify({ email, password: randomBytes(10).toString('hex') }), {
      mode: 0o600,
      flag: 'wx',
    });
  }
  const { email, password } = JSON.parse(readFileSync(config, 'utf8'));
  if (!email.endsWith('@example.com'))
    throw new Error('Only fictional @example.com users are supported');
  const { chromium } = requireFromE2e('@playwright/test');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      baseURL,
      locale: 'en-US',
      viewport: { width: 1336, height: 812 },
      colorScheme: 'light',
      serviceWorkers: 'block',
    });
    const api = context.request;
    const signed = await api.post(signup ? '/api/auth/sign-up/email' : '/api/auth/sign-in/email', {
      maxRedirects: 0,
      headers: { Origin: baseURL },
      data: { email, password, ...(signup && { name: 'Lab' }) },
    });
    if (!signed.ok()) throw new Error('Lab sign-in failed');
    if (command === 'seed') return await seed(api);
    await capture(context);
  } finally {
    await browser.close();
  }
}

function render() {
  const convert = (...args) => execFileSync('magick', args);
  const webp = (name) => join(output, `${name}.webp`);
  const states = ['grid', 'editor', 'list', 'dark'];
  for (const state of states) {
    convert(raw(`web-${state}`), '-strip', '-quality', '94', webp(`web-${state}`));
  }
  convert(
    '-delay',
    '210',
    raw('web-grid'),
    raw('web-editor'),
    raw('web-list'),
    raw('web-dark'),
    '-resize',
    '920x',
    '-strip',
    '-loop',
    '0',
    '-layers',
    'Optimize',
    join(output, 'tour.gif'),
  );
  if (command === 'render-web') return;
  for (const state of [...states, 'create', 'drawer', 'search']) {
    convert(
      raw(`android-${state}`),
      '-resize',
      '640x1440>',
      '-strip',
      '-quality',
      '94',
      webp(`android-${state}`),
    );
  }
  const pair = (web, android, path) => {
    convert(
      raw(web),
      '(',
      '-size',
      '24x812',
      'xc:none',
      ')',
      '(',
      raw(android),
      '-resize',
      'x812',
      ')',
      '-background',
      'none',
      '+append',
      '-strip',
      '-quality',
      '95',
      path,
    );
  };
  pair('web-grid', 'android-grid', webp('openkeep'));
  pair('web-dark', 'android-dark', webp('openkeep-dark'));
  // Magnify the top of the real boards to keep the first card legible.
  for (const [web, android, target] of [
    ['web-before', 'android-grid', 'before'],
    ['web-after', 'android-after', 'after'],
  ]) {
    convert(
      '(',
      raw(web),
      '-crop',
      '610x598+0+0',
      '+repage',
      ')',
      '(',
      raw(android),
      '-resize',
      '440x',
      '-crop',
      '440x598+0+0',
      '+repage',
      ')',
      '+append',
      raw(target),
    );
  }
  convert(
    '-delay',
    '220',
    raw('before'),
    raw('after'),
    '-strip',
    '-loop',
    '0',
    '-layers',
    'Optimize',
    join(output, 'sync.gif'),
  );
}

mkdirSync(output, { recursive: true });
if (['seed', 'web', 'sync'].includes(command)) await browserTask();
else if (['render', 'render-web'].includes(command)) render();
else throw new Error('Expected seed, web, sync, render-web or render');
