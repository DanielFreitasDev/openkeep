import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepare } from './android-release.mjs';

const scripts = 'apps/android/scripts';
const version = '1.58.0';
const config = JSON.parse(readFileSync('.releaserc.json')).plugins.find(
  (entry) => entry[0] === './scripts/android-release.mjs',
)[1];

test('stable releases always advance, including minor and major rollovers', () => {
  const code = (value) =>
    Number(
      execFileSync(`${scripts}/version-code.sh`, [value], { stdio: ['ignore', 'pipe', 'pipe'] }),
    );
  assert.equal(code('1.57.99'), 1057100);
  assert.equal(code(version), 1058001);
  assert.equal(code('1.58.1'), 1058002);
  assert.ok(code('1.999.999') < code('2.0.0'));
  assert.equal(code('2099.999.999'), 2100000000);
  for (const v of ['01.0.0', '1.2.3-rc.1', '1.1000.0', '2100.0.0', '1.2.1000', '1.2.']) {
    assert.throws(() => code(v));
  }
});

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'openkeep-release-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    ...process.env,
    PLANNED_VERSION: version,
    PATH: `${cwd}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const run = (command, ...args) =>
    execFileSync(command, args, { cwd, env, encoding: 'utf8' }).trim();
  const git = (...args) => run('git', ...args);
  const write = (name, text) => writeFileSync(join(cwd, name), text, { mode: 0o755 });
  for (const directory of [
    scripts,
    'docs',
    'e2e',
    'apps/server',
    'packages/shared/src/constants',
    'dist-release',
  ]) {
    mkdirSync(join(cwd, directory), { recursive: true });
  }
  for (const script of ['version-code.sh', 'recover.sh']) {
    copyFileSync(`${scripts}/${script}`, join(cwd, scripts, script));
  }
  for (const path of config.assets) {
    write(path.replace('apps/*/', 'apps/server/').replace('packages/*/', 'packages/shared/'), '{}');
  }
  write(
    `${scripts}/distribute.sh`,
    `#!/bin/bash
set -eu
git rev-parse HEAD > built-from
for suffix in apk apk.sha256 aab; do echo "signed" > "dist-release/OpenKeep-Android.$suffix"; done
`,
  );
  write(`${scripts}/verify-apk.sh`, '#!/bin/bash\ntest -s dist-release/OpenKeep-Android.apk');
  write('dist-release/compose.yml', 'compose');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', 'release@example.test');
  git('add', '--', 'apps', 'packages', 'e2e', 'CHANGELOG.md', 'docs', 'package.json');
  git('commit', '-qm', 'feat(android): add notes');
  git('init', '-q', '--bare', 'remote');
  git('remote', 'add', 'origin', join(cwd, 'remote'));
  write('package.json', JSON.stringify({ version }));
  const release = () =>
    prepare(config, {
      cwd,
      env,
      nextRelease: { version, notes: 'Notes' },
      branch: { name: 'main' },
    });
  return { cwd, git, run, write, release };
}

test('the commit pushed for tagging is exactly the one used to build Android', (t) => {
  const { cwd, git, release } = fixture(t);
  release();
  assert.equal(
    readFileSync(join(cwd, 'built-from'), 'utf8').trim(),
    git('rev-parse', 'origin/main'),
  );
});

test('a missing installer prevents the release commit from reaching main', (t) => {
  const { write, git, release } = fixture(t);
  write(`${scripts}/distribute.sh`, '#!/bin/bash\nexit 0');
  assert.throws(release, /OpenKeep-Android.apk/);
  assert.equal(git('ls-remote', 'origin'), '');
});

test('recovery completes a partial draft once and rejects mismatched bytes', (t) => {
  const { cwd, git, run, write, release } = fixture(t);
  release();
  git('tag', `v${version}`);
  mkdirSync(join(cwd, 'scripts'));
  write('scripts/pin-compose.mjs', '');
  write(
    'gh',
    `#!/bin/bash
set -eu
case "$1 $2" in
  "repo view") echo owner/repo ;;
  "api "*) git rev-parse HEAD ;;
  "release list") echo '[{"tagName":"v1.58.0"}]' ;;
  "release view") cat state ;;
  "release upload")
    [[ "$#" == 6 && "$6" == dist-release/OpenKeep-Android.apk.sha256 ]]
    echo upload >> actions
    cp complete state ;;
  "release edit")
    [[ "$6" == --draft=false ]]
    echo publish >> actions
    jq '.isDraft=false' state > published
    mv published state ;;
  *) exit 99 ;;
esac`,
  );
  const assets = [
    'dist-release/compose.yml',
    'docs/openapi.json',
    'dist-release/OpenKeep-Android.apk',
    'dist-release/OpenKeep-Android.apk.sha256',
  ].map((file) => ({
    name: file.split('/').pop(),
    digest: `sha256:${run('sha256sum', file).split(' ')[0]}`,
  }));
  write('state', JSON.stringify({ isDraft: true, assets: assets.slice(0, 3) }));
  write('complete', JSON.stringify({ isDraft: true, assets }));
  const recover = () => run(`${scripts}/recover.sh`, version);
  recover();
  recover();
  write('dist-release/OpenKeep-Android.apk', 'changed');
  assert.throws(recover, /Unexpected digest/);
  assert.equal(readFileSync(join(cwd, 'actions'), 'utf8'), 'upload\npublish\n');
});
