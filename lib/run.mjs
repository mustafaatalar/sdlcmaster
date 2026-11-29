import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const WSL_BASH = /[\\/]Windows[\\/](System32|Sysnative)[\\/]bash\.exe$/i;

function whereBash() {
  const r = spawnSync('where', ['bash'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
}

// Test komutunu çalıştıracak bash yolu; null: platform kabuğu (shell: true). Windows'ta komutlar
// cmd.exe yerine Git Bash ile çalışır: önce CLAUDE_CODE_GIT_BASH_PATH, sonra PATH'teki bash
// (WSL'in System32\bash.exe'si hariç).
export function shellFor({ platform = process.platform, env = process.env, exists = fs.existsSync, where = whereBash } = {}) {
  if (platform !== 'win32') return null;
  const fromEnv = env.CLAUDE_CODE_GIT_BASH_PATH;
  if (fromEnv && exists(fromEnv)) return fromEnv;
  return where().find((p) => !WSL_BASH.test(p) && exists(p)) ?? null;
}

export function runCommand(cmd, cwd, env = {}) {
  const opts = { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  const bash = shellFor();
  // CHERE_INVOKING: Git Bash'in giriş profili çalışma dizinini HOME'a çevirmesin.
  const r = bash
    ? spawnSync(bash, ['-lc', cmd], { ...opts, env: { ...process.env, ...env, CHERE_INVOKING: '1' } })
    : spawnSync(cmd, { ...opts, shell: true, env: { ...process.env, ...env } });
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  return { ok: !r.error && r.status === 0, output };
}
