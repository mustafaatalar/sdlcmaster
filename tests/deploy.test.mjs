import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';
import { dnsDecision, releaseId } from '../lib/deploy.mjs';
import { shellQuote, sshArgs, sshBin } from '../lib/remote.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'sdlc.mjs');
const REMOTE_SCRIPT = path.join(ROOT, 'server', 'sdlc-remote');
const win = process.platform === 'win32';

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
if (cmd.includes('setup-version')) out(env.FAKE_REMOTE_SETUP ?? '1');
else if (cmd.includes('cat >')) {}
else if (/sdlc-remote --version$/.test(cmd)) out(env.FAKE_REMOTE_VERSION ?? '1');
else if (/sdlc-remote deploy /.test(cmd)) {
  out('> Sürüm açılıyor');
  out('derleme çıktısı');
  last(env.FAKE_REMOTE_DEPLOY ?? JSON.stringify({ ok: true, release: argv[3], url: env.FAKE_URL, port: 20001, https: false, dns: 'tanımsız', cert: null, verified: false }));
} else if (/sdlc-remote rollback /.test(cmd)) {
  last(env.FAKE_REMOTE_ROLLBACK ?? JSON.stringify({ ok: true, current: '20261128-000000-abcdef1', dbRestored: true, backup: 'x', backupDate: 'y', previousHealthy: true, message: 'Önceki sürüme (20261128-000000-abcdef1) geri dönüldü.' }));
} else if (/sdlc-remote confirm /.test(cmd)) last('{"ok":true}');
else last('{"ok":false,"message":"bilinmeyen"}');
`;

const FAKE_DOCKER = `#!/usr/bin/env node
console.log(JSON.stringify({ services: { web: { image: 'x', expose: ['8080'] } } }));
`;

function fakes() {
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

const BRD_DOC = 'docs/analysis/brd/BRD-001-egitim.md';

// main'de, origin'e push edilmiş, deploy ayarlı proje; BRD-001 Geliştirmede, CR-002 Taslak.
function project({ host = '10.0.0.5', acceptanceCommand = 'node -e ""', domain = null, testCommand = 'node -e ""' } = {}) {
  const dir = makeTempRepo();
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.acceptanceCommand = acceptanceCommand;
  cfg.domain = domain;
  cfg.testCommand = testCommand;
  if (host) cfg.deploy = { host, user: 'deploy', service: 'web', port: 8080 };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'docker-compose.yml'), 'services: {}\n');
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
async function liveServer(sha) {
  const s = http.createServer((q, r) => {
    if (q.url === '/__sdlc/release') {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ sha, release: 'x', date: 'd', by: 'b' }));
    } else r.end('ok');
  });
  await new Promise((res) => s.listen(0, '127.0.0.1', res));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((res) => s.close(res)) };
}

function runCli(cwd, f, env = {}, ...args) {
  return new Promise((resolve) => {
    const c = spawn('node', [BIN, 'deploy', ...args], {
      cwd,
      env: { ...process.env, SDLC_SSH: f.ssh, SDLC_DOCKER: f.docker, ...env },
    });
    let stdout = '';
    let stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    c.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

const status = (dir, rel) => /^Durum: (.+)$/m.exec(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'))[1];
const remoteCmds = (f) => f.calls().map((c) => c.cmd);

test('remote: sshBin, sshArgs, shellQuote', () => {
  const old = process.env.SDLC_SSH;
  delete process.env.SDLC_SSH;
  assert.equal(sshBin(), 'ssh');
  process.env.SDLC_SSH = '/x/ssh';
  assert.equal(sshBin(), '/x/ssh');
  if (old === undefined) delete process.env.SDLC_SSH;
  else process.env.SDLC_SSH = old;
  assert.deepEqual(sshArgs({ host: 'h', user: 'u' }), ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', 'u@h']);
  assert.equal(shellQuote("a b'c"), "'a b'\\''c'");
});

test('deploy: releaseId biçimi', () => {
  assert.equal(releaseId(new Date(Date.UTC(2026, 10, 29, 8, 5, 9)), 'abc1234'), '20261129-080509-abc1234');
});

test('deploy: dnsDecision', async () => {
  const lookup = (map) => async (name) => {
    if (!(name in map)) throw new Error('ENOTFOUND');
    return map[name].map((address) => ({ address, family: 4 }));
  };
  assert.deepEqual(await dnsDecision(null, '1.2.3.4', lookup({})), { domain: null, https: false });
  assert.deepEqual(await dnsDecision('a.com', '1.2.3.4', lookup({ 'a.com': ['1.2.3.4'], '1.2.3.4': ['1.2.3.4'] })), { domain: 'a.com', https: true });
  assert.deepEqual(await dnsDecision('a.com', '1.2.3.4', lookup({ 'a.com': ['5.6.7.8'], '1.2.3.4': ['1.2.3.4'] })), { domain: 'a.com', https: false });
  assert.deepEqual(await dnsDecision('a.com', '1.2.3.4', lookup({ '1.2.3.4': ['1.2.3.4'] })), { domain: 'a.com', https: false });
});

test('CLI deploy: iş branch\'inde çalışmaz, sunucuya bağlanmaz', { skip: win }, async () => {
  const { dir } = project();
  git(dir, 'checkout', '-b', 'cr/002-rapor');
  const f = fakes();
  const r = await runCli(dir, f);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /yalnız ana sürümden \(main\)/);
  assert.equal(f.calls().length, 0);
});

test('CLI deploy: ön kontrol hataları sunucuya bağlanmadan durur', { skip: win }, async () => {
  const f = fakes();
  // Kirli ağaç
  {
    const { dir } = project();
    fs.writeFileSync(path.join(dir, 'kirli.txt'), 'x');
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /kaydedilmemiş değişiklikler/);
  }
  // main origin'in gerisinde
  {
    const { dir, bare } = project();
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-clone-'));
    git(other, 'clone', bare, '.');
    git(other, 'config', 'user.name', 'B');
    git(other, 'config', 'user.email', 'b@example.com');
    fs.writeFileSync(path.join(other, 'yeni.txt'), 'x');
    git(other, 'add', '-A');
    git(other, 'commit', '-m', 'yeni');
    git(other, 'push', 'origin', 'main');
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /origin\/main/);
  }
  // origin yok
  {
    const { dir } = project();
    git(dir, 'remote', 'remove', 'origin');
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Deploy için ortak git deposu \(origin\) gerekli\./);
  }
  // deploy.host yok
  {
    const { dir } = project({ host: null });
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Bu projede sunucu tanımlı değil \(\.sdlc\/config\.json → deploy\.host\)\./);
  }
  // acceptanceCommand yok
  {
    const { dir } = project({ acceptanceCommand: null });
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /kabul testi komutu tanımlı değil/);
  }
  // testCommand başarısız
  {
    const { dir } = project({ testCommand: 'node -e "console.log(\'birim hatasi\'); process.exit(1)"' });
    const r = await runCli(dir, f);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Testler başarısız; deploy yapılmadı/);
    assert.match(r.stderr, /birim hatasi/);
  }
  assert.equal(f.calls().length, 0);
});

test('CLI deploy: başarılı yol — betik sürümü, deploy, confirm, Canlıda (dev) commit + push', { skip: win }, async () => {
  const baseFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-acc-')), 'base.txt');
  const { dir, bare } = project({ acceptanceCommand: `node -e "require('fs').writeFileSync('${baseFile}', process.env.BASE_URL)"` });
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  const live = await liveServer(head);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.url, live.url);
    assert.equal(out.sha, head);
    assert.match(out.release, new RegExp(`^\\d{8}-\\d{6}-${head.slice(0, 7)}`));
    assert.equal(out.tests, 'passed');
    assert.equal(out.rolledBack, false);
    assert.deepEqual(out.live, ['BRD-001']);
    assert.equal(out.https, false);
    assert.equal(out.dns, 'tanımsız');
    assert.match(r.stderr, /> Sürüm açılıyor/);

    const calls = f.calls();
    assert.deepEqual(calls[0].args, ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', 'deploy@10.0.0.5']);
    const cmds = calls.map((c) => c.cmd);
    const iv = cmds.findIndex((c) => /sdlc-remote --version$/.test(c));
    const id = cmds.findIndex((c) => c.includes(`/srv/projects/.sdlc/bin/sdlc-remote deploy deneme ${out.release} --service web --port 8080 --health / --by Test Kullanici`));
    const ic = cmds.findIndex((c) => c === '/srv/projects/.sdlc/bin/sdlc-remote confirm deneme');
    assert.ok(iv >= 0 && iv < id && id < ic, cmds.join('\n'));
    assert.ok(!cmds.some((c) => c.includes('rollback')));
    assert.ok(!cmds.some((c) => c.includes('cat >')));
    assert.ok(!cmds[id].includes('--domain'));

    const tar = f.stdinOf(calls[id]);
    assert.ok(tar.length > 1024);
    assert.ok(tar.includes(Buffer.from(`comment=${head}`)), 'pax başlığında commit kimliği');
    assert.ok(tar.includes(Buffer.from('README.md')));

    assert.equal(fs.readFileSync(baseFile, 'utf8'), live.url);
    assert.equal(status(dir, BRD_DOC), 'Canlıda (dev)');
    assert.equal(status(dir, 'docs/analysis/cr/CR-002-rapor.md'), 'Taslak');
    assert.match(fs.readFileSync(path.join(dir, 'docs', 'analysis', 'INDEX.md'), 'utf8'), /^\| BRD-001 \| Eğitim \| Canlıda \(dev\) \|/m);
    assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'docs: BRD-001 canlıda (dev)');
    assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');
    assert.equal(git(dir, 'status', '--porcelain').trim(), '');
    assert.equal(git(bare, 'rev-parse', 'main').trim(), git(dir, 'rev-parse', 'HEAD').trim());
  } finally {
    await live.close();
  }
});

test('CLI deploy: uzak build başarısız → rollback yok, durumlar değişmez', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const fail = JSON.stringify({ ok: false, stage: 'build', rolledBack: false, firstDeploy: false, previousHealthy: null, message: 'Derleme (docker compose build) başarısız; çalışan sürüme dokunulmadı.' });
  const r = await runCli(dir, f, { FAKE_REMOTE_DEPLOY: fail });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /build/);
  assert.match(r.stderr, /derleme çıktısı/);
  assert.equal(r.stdout, '');
  assert.ok(!remoteCmds(f).some((c) => c.includes('rollback')));
  assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
  assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'kurulum');
});

test('CLI deploy: uzak genel hata (aşamasız JSON) Türkçe mesajla raporlanır', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_REMOTE_DEPLOY: '{"ok":false,"message":"Ortam kilitli."}' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Ortam kilitli\./);
  assert.ok(!remoteCmds(f).some((c) => c.includes('rollback')));
});

test('CLI deploy: yayındaki sürüm yanlışsa bayraksız rollback, geri alındı', { skip: win }, async () => {
  const { dir } = project();
  const live = await liveServer('0'.repeat(40));
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /geri alındı/);
    assert.match(r.stderr, /önceki sürüm çalışıyor/);
    const cmds = remoteCmds(f);
    assert.ok(cmds.includes('/srv/projects/.sdlc/bin/sdlc-remote rollback deneme'), cmds.join('\n'));
    assert.ok(!cmds.some((c) => c.includes('confirm')));
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
  } finally {
    await live.close();
  }
});

test('CLI deploy: kabul testi başarısız → rollback, önceki sürüm de açılmadıysa söyler', { skip: win }, async () => {
  const { dir } = project({ acceptanceCommand: 'node -e "console.log(\'kabul hatasi\'); process.exit(1)"' });
  const live = await liveServer(git(dir, 'rev-parse', 'HEAD').trim());
  const f = fakes();
  const rb = JSON.stringify({ ok: true, current: '20261128-000000-abcdef1', dbRestored: true, backup: 'x', backupDate: 'y', previousHealthy: false, message: 'Önceki sürüme geri dönüldü, ancak önceki sürüm sağlık kontrolünden geçmedi.' });
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url, FAKE_REMOTE_ROLLBACK: rb });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /geri alındı/);
    assert.match(r.stderr, /önceki sürüm de açılmadı/);
    assert.match(r.stderr, /kabul hatasi/);
    const cmds = remoteCmds(f);
    assert.ok(cmds.includes('/srv/projects/.sdlc/bin/sdlc-remote rollback deneme'));
    assert.ok(!cmds.some((c) => c.includes('confirm')));
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
    assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'kurulum');
  } finally {
    await live.close();
  }
});

for (const version of ['0', 'bilinmiyor']) test(`CLI deploy: uzak betik eskiyse/okunamazsa (${version}) önce yüklenir, sonra deploy`, { skip: win }, async () => {
  const { dir } = project();
  const live = await liveServer(git(dir, 'rev-parse', 'HEAD').trim());
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url, FAKE_REMOTE_VERSION: version });
    assert.equal(r.status, 0, r.stderr);
    const calls = f.calls();
    const iu = calls.findIndex((c) => c.cmd.includes('cat > /srv/projects/.sdlc/bin/sdlc-remote.new'));
    const id = calls.findIndex((c) => c.cmd.includes('sdlc-remote deploy '));
    assert.ok(iu >= 0 && iu < id, calls.map((c) => c.cmd).join('\n'));
    assert.match(calls[iu].cmd, /mkdir -p \/srv\/projects\/\.sdlc\/bin && cat > .*\.new && chmod 755 .*\.new && mv .*\.new \/srv\/projects\/\.sdlc\/bin\/sdlc-remote$/);
    assert.equal(f.stdinOf(calls[iu]).toString('utf8'), fs.readFileSync(REMOTE_SCRIPT, 'utf8').replace(/\r\n/g, '\n'));
  } finally {
    await live.close();
  }
});

test('CLI deploy: sunucu kurulumu eksikse durur', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_REMOTE_SETUP: '0' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Sunucu kurulumu eksik ya da eski; 'sdlc server setup' ile kurun\/güncelleyin\./);
  assert.ok(!remoteCmds(f).some((c) => c.includes('deploy ')));
});

test('CLI deploy: ssh bağlanamazsa (255) açık hata', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_SSH_EXIT: '255' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Sunucuya bağlanılamadı \(deploy@10\.0\.0\.5\)\. SSH anahtarınızın sunucuya eklendiğinden emin olun\./);
});

test('CLI deploy: sunucudaki betik eklentiden yeniyse yüklemeden durur', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_REMOTE_VERSION: '99' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Sunucudaki betik eklentinizden yeni; eklentiyi güncelleyin \(claude plugin update sdlc@sdlc\)\./);
  assert.ok(!remoteCmds(f).some((c) => c.includes('cat >') || c.includes('sdlc-remote deploy ')));
});

test('CLI deploy: deploy sırasında oturum koparsa (satır + 255) bağlantı koptu raporu, rollback yok', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_SSH_DROP: 'deploy' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /bağlantı kopmuş olabilir/);
  assert.match(r.stderr, /sdlc deploy --status/);
  assert.doesNotMatch(r.stderr, /Sunucuya bağlanılamadı/);
  assert.ok(!remoteCmds(f).some((c) => c.includes('rollback')));
  assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
});

for (const [mode, reason] of [['FAKE_SSH_DROP', /onaylanamadı: sunucu bağlantısı koptu/], ['FAKE_SSH_REFUSE', /onaylanamadı: Sunucuya bağlanılamadı/]]) {
  test(`CLI deploy: confirm sırasında bağlantı hatası (${mode}) bağlamıyla raporlanır`, { skip: win }, async () => {
    const { dir } = project();
    const live = await liveServer(git(dir, 'rev-parse', 'HEAD').trim());
    const f = fakes();
    try {
      const r = await runCli(dir, f, { FAKE_URL: live.url, [mode]: 'confirm' });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /Deploy ve kabul testleri başarılı/);
      assert.match(r.stderr, reason);
      assert.match(r.stderr, /Sürüm doğrulanmadı olarak kaldı; iş kalemlerinin durumu değiştirilmedi\./);
      assert.match(r.stderr, /sdlc deploy --verify/);
      assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
      assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'kurulum');
    } finally {
      await live.close();
    }
  });
}

test('CLI deploy: ilk deploy doğrulanamaz ve geri alınacak sürüm yoksa yeni sürümün çalıştığını söyler', { skip: win }, async () => {
  const { dir } = project();
  const live = await liveServer('0'.repeat(40));
  const f = fakes();
  const rb = JSON.stringify({ ok: false, current: '20261129-100000-abcdef1', dbRestored: false, backup: null, backupDate: null, previousHealthy: null, message: 'Geri dönülecek önceki sürüm yok.' });
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url, FAKE_REMOTE_ROLLBACK: rb });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Geri alma başarısız: Geri dönülecek önceki sürüm yok\./);
    assert.match(r.stderr, /Yeni sürüm \(20261129-100000-abcdef1\) çalışmaya devam ediyor ve doğrulanmadı\./);
    assert.match(r.stderr, /'sdlc deploy --verify'/);
    assert.match(r.stderr, /'sdlc deploy --rollback'/);
  } finally {
    await live.close();
  }
});

test('CLI deploy: confirm sonrası push başarısızsa deploy\'un canlıda olduğunu söyler', { skip: win }, async () => {
  const { dir } = project();
  const hook = path.join(dir, '.git', 'hooks', 'pre-push');
  fs.writeFileSync(hook, '#!/bin/sh\necho push reddedildi >&2\nexit 1\n');
  fs.chmodSync(hook, 0o755);
  const live = await liveServer(git(dir, 'rev-parse', 'HEAD').trim());
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url });
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`Deploy başarılı ve canlıda \\(${live.url.replace(/[.]/g, '\\.')}, sürüm `));
    assert.match(r.stderr, /uzak depoya gönderilemedi/);
    assert.ok(remoteCmds(f).some((c) => c.endsWith('confirm deneme')));
  } finally {
    await live.close();
  }
});

test("CLI deploy: --by değeri kabuktan bozulmadan geçer (O'Brien Ş)", { skip: win }, async () => {
  const { dir } = project();
  git(dir, 'config', 'user.name', "O'Brien Ş");
  const live = await liveServer(git(dir, 'rev-parse', 'HEAD').trim());
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_URL: live.url });
    assert.equal(r.status, 0, r.stderr);
    const call = f.calls().find((c) => c.argv[1] === 'deploy');
    assert.equal(call.argv[call.argv.indexOf('--by') + 1], "O'Brien Ş");
    assert.equal(call.argv[call.argv.length - 1], "O'Brien Ş");
  } finally {
    await live.close();
  }
});
