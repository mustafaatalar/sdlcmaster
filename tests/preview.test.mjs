import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort, writeOverride } from '../lib/preview.mjs';
import { initProject } from '../lib/init.mjs';
import { makeTempRepo, git } from './helpers.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const win = process.platform === 'win32';

test('writeOverride: host:port eşlemesi ve servis adı; envFile yoksa env_file yok', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-ov-')), 'o.yml');
  writeOverride(f, { service: 'web', hostPort: 23456, containerPort: 8080 });
  const y = fs.readFileSync(f, 'utf8');
  assert.match(y, /"127\.0\.0\.1:23456:8080"/);
  assert.match(y, /^ {2}web:$/m);
  assert.doesNotMatch(y, /env_file/);
});

test('writeOverride: envFile verilince env_file satırı', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-ov-')), 'o.yml');
  writeOverride(f, { service: 'api', hostPort: 1, containerPort: 2, bindHost: '0.0.0.0', envFile: '.sdlc/secrets.env' });
  const y = fs.readFileSync(f, 'utf8');
  assert.match(y, /env_file:\s*\n\s*- \.sdlc\/secrets\.env/);
  assert.match(y, /"0\.0\.0\.0:1:2"/);
});

test('freePort: bağlanabilir bir port döner', async () => {
  const p = await freePort();
  assert.ok(Number.isInteger(p) && p > 0);
  await new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(p, '127.0.0.1', () => s.close(resolve));
  });
});

// Sahte docker: çağrıları log'a yazar; config geçerli JSON döner; up -d override'daki porta sunucu açar; down kapatır.
const FAKE = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
const dir = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, 'docker.log'), args.join(' ') + '\\n');
const pidFile = path.join(dir, 'server.pid');
if (args.includes('config')) {
  console.log(JSON.stringify({ services: { web: { image: 'x', expose: ['8080'] } } }));
} else if (args.includes('up')) {
  const files = args.flatMap((a, i) => (args[i - 1] === '-f' ? [a] : []));
  const ov = fs.readFileSync(files[files.length - 1], 'utf8');
  const port = /127\\.0\\.0\\.1:(\\d+):/.exec(ov)[1];
  const code = "require('http').createServer((q,s)=>s.end('ok')).listen(" + port + ",'127.0.0.1')";
  const c = spawn(process.execPath, ['-e', code], { detached: true, stdio: 'ignore' });
  c.unref();
  fs.writeFileSync(pidFile, String(c.pid));
} else if (args.includes('down')) {
  try { process.kill(Number(fs.readFileSync(pidFile, 'utf8'))); } catch {}
}
`;

function fakeDocker() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakedocker-'));
  const f = path.join(d, 'docker.mjs');
  fs.writeFileSync(f, FAKE);
  fs.chmodSync(f, 0o755);
  return { bin: f, log: () => (fs.existsSync(path.join(d, 'docker.log')) ? fs.readFileSync(path.join(d, 'docker.log'), 'utf8') : ''), dir: d };
}

function stopServer(d) {
  try {
    process.kill(Number(fs.readFileSync(path.join(d.dir, 'server.pid'), 'utf8')));
  } catch {
    // zaten kapalı
  }
}

// Onaylı cr/002-x, origin'e push edilmiş, temiz ağaç.
function project({ acceptanceCommand, approve = true } = {}) {
  const dir = makeTempRepo({ sdlc: false });
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.acceptanceCommand = acceptanceCommand ?? null;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'docker-compose.yml'), 'services: {}\n');
  fs.writeFileSync(path.join(dir, 'docs', 'analysis', 'baseline', '00-sistem-ozeti.md'), '# Sistem Özeti\n\nMevcut sistem.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'kurulum');
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-u', 'origin', 'main');
  const nc = spawnSync('node', [BIN, 'new-cr', '--title', 'X'], { cwd: dir, encoding: 'utf8' });
  assert.equal(nc.status, 0, nc.stderr);
  if (approve) assert.equal(spawnSync('node', [BIN, 'approve'], { cwd: dir, encoding: 'utf8' }).status, 0);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'analiz');
  git(dir, 'push', '-u', 'origin', git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim());
  return dir;
}

const run = (cwd, d, ...args) =>
  spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SDLC_DOCKER: d.bin } });

const ACCEPT_OK = `node -e "process.exit(process.env.BASE_URL.startsWith('http://localhost:')?0:1)"`;
const doc = (dir) => fs.readFileSync(path.join(dir, 'docs', 'analysis', 'cr', fs.readdirSync(path.join(dir, 'docs', 'analysis', 'cr')).find((f) => /^CR-\d{3}(?:[a-z]{2,4})?-x/.test(f))), 'utf8');

test('CLI preview: başarılı akış, Önizlemede, build sonra up -d; override proje ağacında değil', { skip: win }, () => {
  const dir = project({ acceptanceCommand: ACCEPT_OK });
  const d = fakeDocker();
  const override = path.join(os.tmpdir(), 'sdlc-deneme-preview.override.yml');
  try {
    fs.rmSync(override, { force: true });
    const r = run(dir, d, 'preview');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.project, 'deneme-preview');
    assert.equal(out.tests, 'passed');
    assert.equal(out.status, 'Önizlemede');
    assert.match(out.url, /^http:\/\/localhost:\d+$/);
    assert.match(doc(dir), /^Durum: Önizlemede$/m);
    const log = d.log();
    assert.ok(log.includes(`-p deneme-preview -f docker-compose.yml -f ${override} build`), log);
    assert.ok(log.indexOf(' build') < log.indexOf(' up -d'), log);
    assert.doesNotMatch(log, /\bdown\b/);
    assert.ok(fs.existsSync(override), 'geçici override yazılmadı');
    assert.ok(!fs.existsSync(path.join(dir, '.sdlc', 'preview.override.yml')), 'override proje ağacına yazıldı');
    assert.match(git(dir, 'log', '-1', '--format=%s').trim(), /^docs\(CR-001ma\): önizlemede$/);
    assert.equal(git(dir, 'status', '--porcelain').trim(), '');
    assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), git(dir, 'rev-parse', '@{u}').trim());
  } finally {
    stopServer(d);
    fs.rmSync(override, { force: true });
  }
});

test('CLI preview: acceptanceCommand yoksa hata', { skip: win }, () => {
  const dir = project({ acceptanceCommand: null });
  const d = fakeDocker();
  const r = run(dir, d, 'preview');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /kabul testi komutu tanımlı değil/);
  assert.doesNotMatch(d.log(), /\bup\b/);
});

test('CLI preview: secrets.env gitignore\'da değilse bağlamadan durur', { skip: win }, () => {
  const dir = project({ acceptanceCommand: ACCEPT_OK });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  fs.writeFileSync(path.join(dir, '.sdlc', 'secrets.env'), 'A=gizli\n');
  const d = fakeDocker();
  const r = run(dir, d, 'preview');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sdlc init --upgrade/);
  assert.match(r.stderr, /gitignore|ignore/);
  assert.doesNotMatch(d.log(), /\b(build|up)\b/);
});

test('CLI preview: gitignore\'lu secrets.env geçici override\'a env_file ile bağlanır', { skip: win }, () => {
  const dir = project({ acceptanceCommand: ACCEPT_OK });
  fs.writeFileSync(path.join(dir, '.sdlc', 'secrets.env'), 'A=gizli\n');
  const d = fakeDocker();
  const override = path.join(os.tmpdir(), 'sdlc-deneme-preview.override.yml');
  try {
    fs.rmSync(override, { force: true });
    const r = run(dir, d, 'preview');
    assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(override, 'utf8'), /env_file:\s*\n\s*- \.sdlc\/secrets\.env/);
  } finally {
    stopServer(d);
    fs.rmSync(override, { force: true });
  }
});

test('CLI preview: taslak CR reddedilir', { skip: win }, () => {
  const dir = project({ acceptanceCommand: ACCEPT_OK, approve: false });
  const d = fakeDocker();
  const r = run(dir, d, 'preview');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /onaylanmadı/);
  assert.doesNotMatch(d.log(), /\bup\b/);
});

test('CLI preview: kabul testi başarısızsa exit 1, durum değişmez, down yok', { skip: win }, () => {
  const dir = project({ acceptanceCommand: 'node -e "console.log(\'KABUL-HATASI\');process.exit(1)"' });
  const d = fakeDocker();
  try {
    const r = run(dir, d, 'preview');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /KABUL-HATASI/);
    assert.match(doc(dir), /^Durum: Onaylandı$/m);
    assert.doesNotMatch(d.log(), /\bdown\b/);
    assert.match(d.log(), /\bup -d\b/);
  } finally {
    stopServer(d);
  }
});

test('CLI preview --stop: down; --clean: down -v', { skip: win }, () => {
  const dir = project({ acceptanceCommand: ACCEPT_OK });
  const d = fakeDocker();
  const a = run(dir, d, 'preview', '--stop');
  assert.equal(a.status, 0, a.stderr);
  assert.deepEqual(JSON.parse(a.stdout), { stopped: true });
  assert.match(d.log(), /-p deneme-preview -f docker-compose\.yml down\n/);
  const b = run(dir, d, 'preview', '--stop', '--clean');
  assert.equal(b.status, 0, b.stderr);
  assert.match(d.log(), /-p deneme-preview -f docker-compose\.yml down -v\n/);
});
