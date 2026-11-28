import { spawnSync } from 'node:child_process';

export function runCommand(cmd, cwd) {
  const r = spawnSync(cmd, { shell: true, cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${r.stdout || ''}${r.stderr || ''}`;
  return { ok: !r.error && r.status === 0, output };
}
