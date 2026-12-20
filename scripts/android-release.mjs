// semantic-release prepare hook. Keep the version commit local until its APK
// passes verification. The stock Git plugin pushes immediately after commit.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function prepare({ assets }, { cwd, env, nextRelease, branch }) {
  const { version, notes } = nextRelease;
  const run = (command, ...args) => execFileSync(command, args, { cwd, env, stdio: 'inherit' });
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  if (branch.name !== 'main' || env.PLANNED_VERSION !== version || manifest.version !== version) {
    throw new Error('The Android, image and Web versions must match the plan for main');
  }

  run('git', 'diff', '--quiet', '--cached');
  run('git', 'add', '--', ...assets);
  run('git', 'commit', '-m', `chore(release): ${version} [skip ci]`, '-m', notes);
  run('apps/android/scripts/distribute.sh', version);

  // The GitHub plugin silently skips missing assets when attaching to a draft.
  for (const path of [
    'dist-release/compose.yml',
    'docs/openapi.json',
    'dist-release/OpenKeep-Android.apk',
    'dist-release/OpenKeep-Android.apk.sha256',
    'dist-release/OpenKeep-Android.aab',
  ]) {
    const file = statSync(join(cwd, path));
    if (!file.isFile() || !file.size) throw new Error(`Missing release asset: ${path}`);
  }
  run('git', 'diff', '--quiet', 'HEAD');
  run('git', 'push', 'origin', 'HEAD:main');
}
