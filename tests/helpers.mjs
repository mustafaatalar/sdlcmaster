import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} başarısız: ${r.stderr}`);
  return r.stdout;
}

export function makeTempRepo({ sdlc = true, branch = 'main' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-test-'));
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test Kullanici');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), '# deneme\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'ilk commit');
  if (sdlc) {
    fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
    const config = {
      name: 'deneme',
      domain: null,
      testCommand: 'node -e ""',
      acceptanceCommand: null,
      testPaths: ['tests'],
      healthPath: '/',
    };
    fs.writeFileSync(path.join(dir, '.sdlc', 'config.json'), JSON.stringify(config, null, 2) + '\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-m', 'sdlc yapılandırması');
  }
  if (branch !== 'main') git(dir, 'checkout', '-b', branch);
  return dir;
}

export function runHook(script, input) {
  const r = spawnSync('node', [script], { input: JSON.stringify(input), encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
