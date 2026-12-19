import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

// Bundle our code (including workspace packages, which ship TS source);
// keep real npm dependencies external so native modules (sharp, pg) work.
const external = Object.keys(pkg.dependencies).filter((d) => !d.startsWith('@openkeep/'));

await build({
  // The CLI is a second entry so an installed image can run `node dist/storage-migrate.js`.
  entryPoints: { index: 'src/index.ts', 'storage-migrate': 'src/cli/storage-migrate.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  external,
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: 'info',
});
