#!/usr/bin/env node
/**
 * OpenKeep-side text extraction for the parity comparison.
 *
 * Reads a scenario file, signs up a synthetic local account, seeds notes
 * through the API, drives the page through the scenario's steps and writes
 * what a person (or a screen reader) would get from it: visible text per
 * element with its line breaks, accessible names and roles as Chrome computes
 * them, placeholders, title attributes and a semantic selector per element.
 *
 *   node scripts/parity/extract-texts.mjs --scenario scripts/parity/scenarios/board-pinned-and-list.json --out-dir tmp/parity
 *   node scripts/parity/extract-texts.mjs --scenario a.json --scenario b.json --runs 2 --out-dir tmp/parity
 *
 * The app must already be running (`pnpm dev`, or the worktree's own ports:
 * OPENKEEP_WEB_PORT / OPENKEEP_API_PORT, as the e2e suite reads them).
 * Playwright comes from the e2e package; nothing is installed for this script.
 */
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

/** Placeholder written in place of the run's synthetic email address. */
export const EMAIL_PLACEHOLDER = '{{email}}';

const DEFAULTS = {
  route: '/',
  viewport: { width: 1440, height: 900 },
  locale: 'en-US',
  theme: 'light',
  timezone: 'America/Fortaleza',
  clock: '2026-12-19T12:00:00-03:00',
  extras: false,
  tips: false,
  displayName: 'Parity User',
};

export function loadScenario(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  if (!raw.name) throw new Error(`${path}: a scenario needs a "name"`);
  return { ...DEFAULTS, ...raw, viewport: { ...DEFAULTS.viewport, ...raw.viewport } };
}

/** Resolves a step target (role/name, label, placeholder, text or test id) to a locator. */
export function locate(scope, target) {
  let base = scope;
  if (target.within) base = locate(scope, target.within);
  const exact = target.exact ?? true;
  let locator;
  if (target.role) locator = base.getByRole(target.role, { name: target.name, exact });
  else if (target.label) locator = base.getByLabel(target.label, { exact });
  else if (target.placeholder) locator = base.getByPlaceholder(target.placeholder, { exact });
  else if (target.text) locator = base.getByText(target.text, { exact });
  else if (target.testId) locator = base.getByTestId(target.testId);
  else
    throw new Error(
      `step target needs role, label, placeholder, text or testId: ${JSON.stringify(target)}`,
    );
  return target.nth === undefined ? locator : locator.nth(target.nth);
}

async function runStep(page, step) {
  const target = step.target ? locate(page, step.target) : null;
  switch (step.action) {
    case 'click':
      return target.click();
    case 'dblclick':
      return target.dblclick();
    case 'hover':
      return target.hover();
    case 'focus':
      return target.focus();
    case 'type':
      if (step.clear) await target.fill('');
      return step.mode === 'fill' ? target.fill(step.text) : target.pressSequentially(step.text);
    case 'press':
      return target ? target.press(step.key) : page.keyboard.press(step.key);
    case 'move':
      return page.mouse.move(step.x, step.y);
    case 'wait':
      return target.waitFor({ state: step.state ?? 'visible' });
    default:
      throw new Error(`unknown step action "${step.action}"`);
  }
}

/** Runs in the page: marks every element worth reporting and returns its raw facts. */
function collectInPage({ scope }) {
  const root = document.querySelector(scope) ?? document.body;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK']);
  const pathOf = (el) => {
    const parts = [];
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const same = node.parentElement
        ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName)
        : [node];
      const tag = node.tagName.toLowerCase();
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    }
    return `css=body > ${parts.join(' > ')}`;
  };
  const out = [];
  const nodes = [root, ...root.querySelectorAll('*')];
  for (const el of nodes) {
    if (SKIP.has(el.tagName) || el.closest('svg') !== null) continue;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (rect.width === 0 && rect.height === 0) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== '');
    const attr = (name) => (el.hasAttribute(name) ? el.getAttribute(name) : null);
    const interactive = el.matches(
      'a[href],button,input,select,textarea,summary,[role],[tabindex],[contenteditable="true"]',
    );
    const placeholder = attr('placeholder');
    const title = attr('title');
    const ariaLabel = attr('aria-label');
    const alt = attr('alt');
    if (
      !(
        ownText ||
        interactive ||
        placeholder !== null ||
        title !== null ||
        ariaLabel !== null ||
        alt !== null
      )
    ) {
      continue;
    }
    const idx = out.length;
    el.setAttribute('data-parity-idx', String(idx));
    out.push({
      idx,
      tag: el.tagName.toLowerCase(),
      text: el.innerText ?? '',
      placeholder,
      title,
      ariaLabel,
      alt,
      value:
        'value' in el && typeof el.value === 'string' && el.type !== 'password' ? el.value : null,
      cssPath: pathOf(el),
    });
  }
  return out;
}

const NO_ROLE = new Set([
  'generic',
  'none',
  'presentation',
  'StaticText',
  'InlineTextBox',
  'LineBreak',
]);

function quote(text) {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Gives every element a semantic selector; repeats get a `>> nth=k` suffix. */
export function assignSelectors(elements) {
  const counts = new Map();
  for (const el of elements) {
    el.baseSelector =
      el.role && !NO_ROLE.has(el.role) && el.accessibleName
        ? `role=${el.role}[name=${quote(el.accessibleName)}s]`
        : el.cssPath;
    counts.set(el.baseSelector, (counts.get(el.baseSelector) ?? 0) + 1);
  }
  const seen = new Map();
  for (const el of elements) {
    const k = seen.get(el.baseSelector) ?? 0;
    seen.set(el.baseSelector, k + 1);
    el.selector =
      counts.get(el.baseSelector) > 1 ? `${el.baseSelector} >> nth=${k}` : el.baseSelector;
  }
  return elements;
}

async function signUp(context, scenario) {
  const email = `parity-${randomUUID().slice(0, 13)}@example.com`;
  const res = await context.request.post('/api/auth/sign-up/email', {
    data: { email, password: 'password-123', name: scenario.displayName },
    headers: {
      // The same per-signup client IP the e2e helper uses, to stay under the auth rate limit.
      'x-forwarded-for': `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`,
    },
  });
  if (!res.ok()) throw new Error(`sign-up failed: ${res.status()} ${await res.text()}`);
  const settings = { openkeepExtras: Boolean(scenario.extras) };
  if (!scenario.tips) settings.dismissedTips = ['dark-theme-promo', 'list-indent'];
  Object.assign(settings, scenario.settings ?? {});
  const patched = await context.request.patch('/api/settings', { data: settings });
  if (!patched.ok())
    throw new Error(`settings failed: ${patched.status()} ${await patched.text()}`);
  return email;
}

async function seed(context, notes = []) {
  for (const note of notes) {
    const res = await context.request.post('/api/notes', {
      data: {
        id: randomUUID(),
        type: 'text',
        title: '',
        bodyHtml: '',
        items: [],
        pinned: false,
        color: 'default',
        background: 'none',
        ...note,
      },
    });
    if (!res.ok())
      throw new Error(`seeding "${note.title}" failed: ${res.status()} ${await res.text()}`);
  }
}

async function axByElement(context, page) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('Accessibility.enable');
  const { nodes: domNodes } = await cdp.send('DOM.getFlattenedDocument', {
    depth: -1,
    pierce: true,
  });
  const backendByIdx = new Map();
  for (const node of domNodes) {
    const attrs = node.attributes ?? [];
    const at = attrs.indexOf('data-parity-idx');
    if (at >= 0) backendByIdx.set(Number(attrs[at + 1]), node.backendNodeId);
  }
  const { nodes: axNodes } = await cdp.send('Accessibility.getFullAXTree');
  const axByBackend = new Map(
    axNodes.filter((n) => n.backendDOMNodeId).map((n) => [n.backendDOMNodeId, n]),
  );
  await cdp.detach();
  return { backendByIdx, axByBackend };
}

/** Runs one scenario against the running app and returns the capture. */
export async function extract(scenario, { baseURL, chromium }) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: scenario.viewport,
      locale: scenario.locale,
      timezoneId: scenario.timezone,
      colorScheme: scenario.theme === 'dark' ? 'dark' : 'light',
      reducedMotion: 'reduce',
      deviceScaleFactor: 1,
    });
    await context.addInitScript(
      (theme) => localStorage.setItem('openkeep-theme', theme),
      scenario.theme,
    );
    if (scenario.clock) await context.clock.setFixedTime(new Date(scenario.clock));
    const email = await signUp(context, scenario);
    await seed(context, scenario.seed?.notes);
    const page = await context.newPage();
    await page.goto(scenario.route);
    if (scenario.ready) await locate(page, scenario.ready).waitFor();
    for (const step of scenario.steps ?? []) await runStep(page, step);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    if (scenario.settleMs) await page.waitForTimeout(scenario.settleMs);

    const scope = scenario.capture?.scope ?? 'body';
    const raw = await page.evaluate(collectInPage, { scope });
    const { backendByIdx, axByBackend } = await axByElement(context, page);
    const elements = raw.map((el) => {
      const ax = axByBackend.get(backendByIdx.get(el.idx));
      const role = ax && !ax.ignored ? (ax.role?.value ?? null) : null;
      return {
        ...el,
        role,
        accessibleName: ax && !ax.ignored ? (ax.name?.value ?? '') : '',
        accessibleDescription: ax && !ax.ignored ? (ax.description?.value ?? '') : '',
      };
    });
    assignSelectors(elements);
    const ariaSnapshot = await page.locator(scope).ariaSnapshot();
    const pageFacts = await page.evaluate(() => ({
      title: document.title,
      lang: document.documentElement.lang,
      path: location.pathname + location.search,
    }));
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('[data-parity-idx]'))
        el.removeAttribute('data-parity-idx');
    });
    await context.close();

    const mask = (text) =>
      typeof text === 'string'
        ? text
            .replaceAll(email, EMAIL_PLACEHOLDER)
            .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '{{id}}')
        : text;
    return {
      schemaVersion: 1,
      note: `Synthetic account email is written as ${EMAIL_PLACEHOLDER}; UUIDs as {{id}}. Nothing else is rewritten.`,
      scenario: {
        name: scenario.name,
        description: scenario.description ?? null,
        route: scenario.route,
        viewport: scenario.viewport,
        locale: scenario.locale,
        theme: scenario.theme,
        timezone: scenario.timezone,
        clock: scenario.clock,
        extras: scenario.extras,
      },
      page: { title: mask(pageFacts.title), lang: pageFacts.lang, path: mask(pageFacts.path) },
      ariaSnapshot: mask(ariaSnapshot),
      elements: elements.map((el) => ({
        selector: mask(el.selector),
        tag: el.tag,
        role: el.role,
        accessibleName: mask(el.accessibleName),
        accessibleDescription: mask(el.accessibleDescription),
        text: mask(el.text),
        placeholder: mask(el.placeholder),
        title: mask(el.title),
        ariaLabel: mask(el.ariaLabel),
        alt: mask(el.alt),
        value: mask(el.value),
      })),
    };
  } finally {
    await browser.close();
  }
}

function args() {
  const argv = process.argv.slice(2);
  const all = (name) => argv.flatMap((a, i) => (a === name ? [argv[i + 1]] : []));
  const one = (name, fallback) => all(name)[0] ?? fallback;
  return {
    scenarios: all('--scenario'),
    outDir: resolve(one('--out-dir', join(repoRoot, 'tmp/parity'))),
    runs: Number(one('--runs', '1')),
    // biome-ignore lint/suspicious/noUndeclaredEnvVars: dev-stack port, read the same way by e2e/playwright.config.ts
    baseURL: one('--base-url', `http://localhost:${process.env.OPENKEEP_WEB_PORT ?? '5173'}`),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = args();
  if (options.scenarios.length === 0) {
    console.error(
      'usage: extract-texts.mjs --scenario FILE [--scenario FILE...] [--out-dir DIR] [--runs N] [--base-url URL]',
    );
    process.exit(2);
  }
  const { chromium } = createRequire(join(repoRoot, 'e2e/package.json'))('@playwright/test');
  mkdirSync(options.outDir, { recursive: true });
  let unstable = false;
  for (const file of options.scenarios) {
    const scenario = loadScenario(resolve(file));
    let first = null;
    for (let run = 1; run <= options.runs; run++) {
      const capture = await extract(scenario, { baseURL: options.baseURL, chromium });
      const text = `${JSON.stringify(capture, null, 2)}\n`;
      if (run === 1) {
        first = text;
        writeFileSync(join(options.outDir, `${scenario.name}.json`), text);
        console.info(
          `${scenario.name}: ${capture.elements.length} elements -> ${join(options.outDir, `${scenario.name}.json`)}`,
        );
      } else if (text === first) {
        console.info(`${scenario.name}: run ${run} identical to run 1`);
      } else {
        unstable = true;
        writeFileSync(join(options.outDir, `${scenario.name}.run${run}.json`), text);
        console.error(`${scenario.name}: run ${run} DIFFERS from run 1 (written beside it)`);
      }
    }
  }
  process.exit(unstable ? 1 : 0);
}
