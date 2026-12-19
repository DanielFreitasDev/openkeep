#!/usr/bin/env node
/**
 * Builds the extension: `dist/chromium` and `dist/firefox` (unpacked, load
 * these in the browser) plus one zip of each. The output is reproducible —
 * same sources, same bytes — so a store reviewer can rebuild and compare.
 *
 *   node scripts/build.mjs          release build
 *   node scripts/build.mjs --out=<dir>  write there instead of dist/ (the tests build into a temp dir)
 *   node scripts/build.mjs --e2e    test build into dist-e2e/chromium (see e2e/tests/extension.spec.ts)
 */
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildManifest } from './manifest.mjs';
import { createZip } from './zip.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const e2e = process.argv.includes('--e2e');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const e2eHosts = (process.env.OPENKEEP_EXTENSION_E2E_HOSTS ?? '').split(',').filter(Boolean);
if (e2e && e2eHosts.length === 0) {
  console.error('build --e2e needs OPENKEEP_EXTENSION_E2E_HOSTS (comma-separated match patterns)');
  process.exit(1);
}

const outArg = process.argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
const outRoot = outArg ? path.resolve(outArg) : path.join(root, e2e ? 'dist-e2e' : 'dist');
await rm(outRoot, { recursive: true, force: true });

async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push({ path: path.relative(base, full).split(path.sep).join('/'), full });
  }
  return out;
}

async function assemble(target) {
  const dir = path.join(outRoot, target);
  await mkdir(dir, { recursive: true });
  await build({
    entryPoints: {
      background: path.join(root, 'src/background.ts'),
      popup: path.join(root, 'src/ui/popup.ts'),
      options: path.join(root, 'src/ui/options.ts'),
    },
    outdir: dir,
    bundle: true,
    // Classic scripts: the same files run as a Chromium service worker, a
    // Firefox event page and a plain <script> in the popup and options pages.
    format: 'iife',
    platform: 'browser',
    target: ['chrome116', 'firefox140'],
    // Syntax-only: drops the `if (__E2E__)` test hook from release builds but keeps
    // names and layout readable for whoever reviews the package.
    minifySyntax: true,
    sourcemap: false,
    legalComments: 'none',
    define: { __E2E__: String(e2e) },
    logLevel: 'warning',
  });
  for (const file of ['popup.html', 'options.html', 'ui.css']) {
    await cp(path.join(root, 'src/ui', file), path.join(dir, file));
  }
  await cp(path.join(root, 'icons'), path.join(dir, 'icons'), { recursive: true });
  const manifest = buildManifest({ target, version, e2eHosts: e2e ? e2eHosts : [] });
  await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return dir;
}

const targets = e2e ? ['chromium'] : ['chromium', 'firefox'];
for (const target of targets) {
  const dir = await assemble(target);
  if (e2e) continue;
  const files = await Promise.all(
    (await listFiles(dir)).map(async (f) => ({ path: f.path, data: await readFile(f.full) })),
  );
  const zipPath = path.join(outRoot, `openkeep-clipper-${version}-${target}.zip`);
  await writeFile(zipPath, createZip(files));
  console.info(
    `extension: ${path.relative(root, dir)} + ${path.basename(zipPath)} (${files.length} files)`,
  );
}
