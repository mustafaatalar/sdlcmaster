import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { runCommand, shellFor } from '../lib/run.mjs';

test('runCommand: başarılı komut ok=true ve stdout+stderr döner', () => {
  const r = runCommand('node -e "console.log(\'a\'); console.error(\'b\')"', os.tmpdir());
  assert.equal(r.ok, true);
  assert.match(r.output, /a/);
  assert.match(r.output, /b/);
});

test('runCommand: başarısız komut ok=false', () => {
  const r = runCommand('node -e "console.error(\'hata\'); process.exit(3)"', os.tmpdir());
  assert.equal(r.ok, false);
  assert.match(r.output, /hata/);
});

test('shellFor: win32 dışında kabuk seçimi yok (shell:true)', () => {
  assert.equal(shellFor({ platform: 'darwin', env: { CLAUDE_CODE_GIT_BASH_PATH: '/bin/bash' }, exists: () => true, where: () => ['/bin/bash'] }), null);
  assert.equal(shellFor({ platform: 'linux', env: {}, exists: () => true, where: () => [] }), null);
});

test('shellFor: win32 önce CLAUDE_CODE_GIT_BASH_PATH, sonra PATH\'teki bash (WSL hariç), yoksa null', () => {
  const git = 'C:\\Program Files\\Git\\bin\\bash.exe';
  const wsl = 'C:\\Windows\\System32\\bash.exe';
  const env = { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Git\\bin\\bash.exe' };
  assert.equal(shellFor({ platform: 'win32', env, exists: () => true, where: () => [git] }), 'D:\\Git\\bin\\bash.exe');
  assert.equal(shellFor({ platform: 'win32', env, exists: (p) => p === git, where: () => [wsl, git] }), git);
  assert.equal(shellFor({ platform: 'win32', env: {}, exists: () => true, where: () => [wsl] }), null);
  assert.equal(shellFor({ platform: 'win32', env: {}, exists: () => true, where: () => [] }), null);
});

test('runCommand: env süreç ortamına eklenir', () => {
  const r = runCommand('node -e "process.exit(process.env.X===\'1\'?0:1)"', os.tmpdir(), { X: '1' });
  assert.equal(r.ok, true);
});
