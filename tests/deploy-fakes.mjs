import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(ROOT, 'bin', 'sdlc.mjs');
export const REMOTE_SCRIPT = path.join(ROOT, 'server', 'sdlc-remote');
export const win = process.platform === 'win32';

// Sahte ssh: argümanları (uzak komut kabuk gibi sözcüklere ayrılmış) ve stdin'i kaydeder; uzak komut adına göre FAKE_REMOTE_* çıktısı verir.
const FAKE_SSH = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const dir = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
// POSIX kabuğu gibi sözcüklere ayırır: tek tırnak, çift tırnak, ters bölü.
function words(s) {
  const out = [];
  let cur = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") {
      const j = s.indexOf("'", i + 1);
      cur = (cur ?? '') + s.slice(i + 1, j);
      i = j;
    } else if (ch === '\\\\') {
      cur = (cur ?? '') + s[++i];
    } else if (ch === '"') {
      let j = i + 1;
      let v = '';
      while (s[j] !== '"') { if (s[j] === '\\\\') j++; v += s[j++]; }
      cur = (cur ?? '') + v;
      i = j;
    } else if (/\\s/.test(ch)) {
      if (cur !== null) out.push(cur);
      cur = null;
    } else cur = (cur ?? '') + ch;
  }
  if (cur !== null) out.push(cur);
  return out;
}
const argv = words(args[args.length - 1]);
const cmd = argv.join(' ');
const n = fs.readdirSync(dir).filter((f) => f.startsWith('stdin-')).length + 1;
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
fs.writeFileSync(path.join(dir, 'stdin-' + n + '.bin'), Buffer.concat(chunks));
fs.appendFileSync(path.join(dir, 'ssh.log'), JSON.stringify({ args: args.slice(0, -1), argv, cmd, stdin: 'stdin-' + n + '.bin' }) + '\\n');
const env = process.env;
if (env.FAKE_SSH_EXIT) {
  process.stderr.write('ssh: connect to host x port 22: Connection refused\\n');
  process.exit(Number(env.FAKE_SSH_EXIT));
}
const out = (s) => process.stdout.write(s + '\\n');
// Kurulu oturumun kopması: verilen uzak komutta önce satır yazılır, sonra 255.
const name = argv[0] === '/srv/projects/.sdlc/bin/sdlc-remote' ? argv[1] : null;
if (env.FAKE_SSH_DROP && env.FAKE_SSH_DROP === name) {
  out('> ' + name + ' başladı');
  process.stderr.write('Connection to x closed by remote host.\\n');
  process.exit(255);
}
if (env.FAKE_SSH_REFUSE && env.FAKE_SSH_REFUSE === name) {
  process.stderr.write('ssh: connect to host x port 22: Connection refused\\n');
  process.exit(255);
}
const last = (s) => { out(s); process.exit(JSON.parse(s).ok ? 0 : 1); };
if (env.FAKE_SSH_DROP_SETUP && /^bash -s -- /.test(cmd)) {
  out('> plan: kurulum');
  process.stderr.write('Connection to x closed by remote host.\\n');
  process.exit(255);
}
if (cmd.includes('setup-version')) out(env.FAKE_REMOTE_SETUP ?? '1');
else if (cmd.includes('cat >')) {}
else if (/sdlc-remote --version$/.test(cmd)) out(env.FAKE_REMOTE_VERSION ?? '1');
else if (/sdlc-remote deploy /.test(cmd)) {
  out('> Sürüm açılıyor');
  out('derleme çıktısı');
  last(env.FAKE_REMOTE_DEPLOY ?? JSON.stringify({ ok: true, release: argv[3], url: env.FAKE_URL, port: 20001, https: false, dns: 'tanımsız', cert: null, verified: false }));
} else if (/sdlc-remote rollback /.test(cmd)) {
  last(env.FAKE_REMOTE_ROLLBACK ?? JSON.stringify({ ok: true, current: '20261128-000000-abcdef1', dbRestored: !argv.includes('--app-only'), backup: 'x', backupDate: 'y', previousHealthy: true, message: 'Önceki sürüme (20261128-000000-abcdef1) geri dönüldü.' }));
} else if (/sdlc-remote status /.test(cmd)) {
  last(env.FAKE_REMOTE_STATUS ?? JSON.stringify({ ok: true, current: '20261129-000000-abcdef1', previous: '20261128-000000-abcdef1', verified: true, url: env.FAKE_URL, log: [] }));
} else if (/sdlc-remote backup-info /.test(cmd)) {
  last(env.FAKE_REMOTE_BACKUP ?? JSON.stringify({ ok: true, backup: 'db-20261128.sql.gz', date: '2026-11-28 10:00' }));
} else if (/sdlc-remote env-set /.test(cmd)) {
  last(env.FAKE_REMOTE_ENVSET ?? JSON.stringify({ ok: true, keys: ['API_KEY'] }));
} else if (/sdlc-remote add-key/.test(cmd)) {
  last(env.FAKE_REMOTE_ADDKEY ?? JSON.stringify({ ok: true, added: true }));
} else if (/sdlc-remote confirm /.test(cmd)) last('{"ok":true}');
else if (/^bash -s -- /.test(cmd)) {
  out('> plan: kurulum');
  for (const l of (env.FAKE_REMOTE_SETUP_LINES ?? '').split('|').filter(Boolean)) out(l);
  last(env.FAKE_REMOTE_SETUP_RESULT ?? JSON.stringify({ ok: true, os: 'ubuntu-24.04', installed: [], existing: { ports: [22], nginxSites: [], containers: [] }, rootLoginAdvice: true }));
}
else last('{"ok":false,"message":"bilinmeyen"}');
`;

const FAKE_DOCKER = `#!/usr/bin/env node
console.log(JSON.stringify({ services: { web: { image: 'x', expose: ['8080'] } } }));
`;

export function fakes() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakessh-'));
  const ssh = path.join(d, 'ssh.mjs');
  fs.writeFileSync(ssh, FAKE_SSH);
  fs.chmodSync(ssh, 0o755);
  const docker = path.join(d, 'docker.mjs');
  fs.writeFileSync(docker, FAKE_DOCKER);
  fs.chmodSync(docker, 0o755);
  const calls = () => {
    const f = path.join(d, 'ssh.log');
    return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  };
  const stdinOf = (call) => fs.readFileSync(path.join(d, call.stdin));
  return { dir: d, ssh, docker, calls, stdinOf };
}

export const BRD_DOC = 'docs/analysis/brd/BRD-001-egitim.md';

// main'de, origin'e push edilmiş, deploy ayarlı proje; BRD-001 Geliştirmede, CR-002 Taslak.
export function project({ host = '10.0.0.5', acceptanceCommand = 'node -e ""', domain = null, testCommand = 'node -e ""' } = {}) {
  const dir = makeTempRepo();
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.acceptanceCommand = acceptanceCommand;
  cfg.domain = domain;
  cfg.testCommand = testCommand;
  if (host) cfg.deploy = { host, user: 'deploy', service: 'web', port: 8080 };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'docker-compose.yml'), 'services: {}\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), '.sdlc/secrets.env\n.sdlc/*.override.yml\n');
  fs.mkdirSync(path.join(dir, 'docs', 'analysis', 'brd'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'analysis', 'cr'), { recursive: true });
  fs.writeFileSync(path.join(dir, ...BRD_DOC.split('/')), '# BRD-001 — Eğitim\n\nDurum: Geliştirmede\n');
  fs.writeFileSync(path.join(dir, 'docs', 'analysis', 'cr', 'CR-002-rapor.md'), '# CR-002 — Rapor\n\nDurum: Taslak\n');
  fs.writeFileSync(path.join(dir, 'docs', 'analysis', 'INDEX.md'),
    '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n'
    + '| BRD-001 | Eğitim | Geliştirmede | 2026-11-01 | |\n| CR-002 | Rapor | Taslak | 2026-11-02 | |\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'kurulum');
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-u', 'origin', 'main');
  return { dir, bare };
}

// /__sdlc/release için verilen sha'yı döner.
export async function liveServer(sha) {
  const s = http.createServer((q, r) => {
    if (q.url === '/__sdlc/release') {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ sha, release: 'x', date: 'd', by: 'b' }));
    } else r.end('ok');
  });
  await new Promise((res) => s.listen(0, '127.0.0.1', res));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((res) => s.close(res)) };
}

// sdlc <sub> <args...> çalıştırır; stdin verilirse çocuğun girdisine yazılır.
export function runSdlc(cwd, f, env, sub, args = [], { input } = {}) {
  return new Promise((resolve) => {
    const c = spawn('node', [BIN, sub, ...args], {
      cwd,
      env: { ...process.env, SDLC_SSH: f.ssh, SDLC_DOCKER: f.docker, ...env },
    });
    let stdout = '';
    let stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    c.on('close', (status) => resolve({ status, stdout, stderr }));
    c.stdin.end(input ?? '');
  });
}

export const runCli = (cwd, f, env = {}, ...args) => runSdlc(cwd, f, env, 'deploy', args);

export const status = (dir, rel) => /^Durum: (.+)$/m.exec(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'))[1];
export const remoteCmds = (f) => f.calls().map((c) => c.cmd);
