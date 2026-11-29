import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setupPayload } from '../lib/remote.mjs';
import { ROOT, fakes, runSdlc, win } from './deploy-fakes.mjs';

const opts = { skip: win ? 'bash betiği testleri Windows\'ta çalışmaz' : false };
const REMOTE_SRC = fs.readFileSync(path.join(ROOT, 'server', 'sdlc-remote'), 'utf8').replace(/\r\n/g, '\n');
const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA ahmet@laptop';
const b64 = (s) => Buffer.from(s).toString('base64');

const UBUNTU = 'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nVERSION_CODENAME=noble\n';
const CENTOS = 'NAME="CentOS Stream"\nVERSION_ID="9"\nID="centos"\nPRETTY_NAME="CentOS Stream 9"\n';

// Geçici "sunucu": yönlendirilmiş dizinler + PATH'te sahte docker/ss.
function makeHost(osRelease = UBUNTU) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-setup-'));
  const h = {
    base,
    root: path.join(base, 'srv', 'projects'),
    nginxEtc: path.join(base, 'etc', 'nginx'),
    sudoers: path.join(base, 'etc', 'sudoers.d'),
    acme: path.join(base, 'var', 'www', 'sdlc-acme'),
    le: path.join(base, 'etc', 'letsencrypt'),
    auth: path.join(base, 'home', 'deploy', '.ssh', 'authorized_keys'),
    osRelease: path.join(base, 'os-release'),
    bin: path.join(base, 'bin'),
  };
  fs.mkdirSync(h.bin);
  fs.writeFileSync(h.osRelease, osRelease);
  const fake = (name, body) => {
    fs.writeFileSync(path.join(h.bin, name), `#!/usr/bin/env bash\n${body}\n`);
    fs.chmodSync(path.join(h.bin, name), 0o755);
  };
  fake('docker', 'case "$*" in "compose version") echo "Docker Compose version v2.29.0" ;; "ps --format {{.Names}}") echo yelken-web; echo yelken-db ;; *) exit 1 ;; esac');
  fake('ss', 'printf "LISTEN 0 4096 0.0.0.0:22 0.0.0.0:*\\nLISTEN 0 511 [::]:80 [::]:*\\nLISTEN 0 511 0.0.0.0:80 0.0.0.0:*\\n"');
  h.env = (extra = {}) => ({
    ...process.env,
    PATH: `${h.bin}${path.delimiter}${process.env.PATH}`,
    SDLC_SETUP_DRYRUN: '1',
    SDLC_OS_RELEASE: h.osRelease,
    SDLC_ROOT: h.root,
    SDLC_NGINX_ETC: h.nginxEtc,
    SDLC_SUDOERS_DIR: h.sudoers,
    SDLC_ACME_DIR: h.acme,
    SDLC_LE_DIR: h.le,
    SDLC_AUTH_KEYS: h.auth,
    ...extra,
  });
  return h;
}

// CLI'nin gönderdiği yükün aynısını `bash -s --` stdin'ine verir (gerçek kullanım biçimi).
function runSetup(h, { email = 'a@b.c', key = KEY, env = {}, args } = {}) {
  const r = spawnSync('bash', ['-s', '--', ...(args ?? ['--email', email, '--pubkey-b64', b64(key)])], {
    input: setupPayload(),
    env: h.env(env),
    encoding: 'utf8',
  });
  const lines = r.stdout.split('\n').filter((l) => l.trim() !== '');
  let json = null;
  try {
    json = JSON.parse(lines[lines.length - 1]);
  } catch {}
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

const read = (f) => fs.readFileSync(f, 'utf8');

test('setup: yük SDLC_REMOTE_B64 + setup.sh (LF)', opts, () => {
  const p = setupPayload();
  assert.match(p, /^SDLC_SETUP_VERSION=1$/m);
  const m = /^SDLC_REMOTE_B64='([A-Za-z0-9+/=]+)'$/m.exec(p);
  assert.ok(m, 'gömülü sdlc-remote (SDLC_REMOTE_B64) yükte değil');
  assert.equal(Buffer.from(m[1], 'base64').toString('utf8'), REMOTE_SRC);
  // Eski işaret yaklaşımı yalnız betikteki açıklamada anılır; veri stdin'in sonundan okunmaz.
  assert.ok(p.includes('__SDLC_REMOTE__'), 'tasarım notu betikte yok');
  assert.ok(!p.includes('\r'));
});

test('setup: Ubuntu 24.04 → ok, os, rapor; DRYRUN yalnız plan satırı yazar', opts, () => {
  const h = makeHost();
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.os, 'ubuntu-24.04');
  assert.equal(r.json.rootLoginAdvice, true);
  assert.ok(Array.isArray(r.json.installed));
  assert.deepEqual(r.json.existing.ports, [22, 80]);
  assert.deepEqual(r.json.existing.containers, ['yelken-web', 'yelken-db']);
  assert.match(r.stdout, /^> plan: useradd .*deploy/m);
  assert.match(r.stdout, /^> plan: certbot register --agree-tos -m a@b\.c --non-interactive$/m);
  assert.match(r.stdout, /^> plan: systemctl reload nginx$/m);
  // docker compose zaten çalışıyor → Docker kurulumu planlanmaz
  assert.doesNotMatch(r.stdout, /docker-ce/);
  assert.ok(!r.json.installed.includes('docker'));
});

test('setup: Debian 12 desteklenir; CentOS → ok:false "Desteklenmeyen", hiçbir şey yazılmaz', opts, () => {
  const d = makeHost('ID=debian\nVERSION_ID="12"\nVERSION_CODENAME=bookworm\nPRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\n');
  const rd = runSetup(d);
  assert.equal(rd.code, 0, rd.stdout + rd.stderr);
  assert.equal(rd.json.os, 'debian-12');

  const h = makeHost(CENTOS);
  const r = runSetup(h);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.json.message, /^Desteklenmeyen sunucu: CentOS Stream 9/);
  assert.ok(!fs.existsSync(h.root));
  assert.ok(!fs.existsSync(h.sudoers));
});

test('setup: iki kez çalıştırma — tek include, sdlc-remote gömülü içerik, setup-version 1, anahtar bir kez', opts, () => {
  const h = makeHost();
  for (let i = 0; i < 2; i++) {
    const r = runSetup(h);
    assert.equal(r.code, 0, r.stdout + r.stderr);
  }
  const inc = read(path.join(h.nginxEtc, 'conf.d', 'sdlc.conf'));
  assert.equal(inc, `include ${path.join(h.nginxEtc, 'sdlc-sites')}/*.conf;\n`);
  assert.ok(fs.statSync(path.join(h.nginxEtc, 'sdlc-sites')).isDirectory());
  const remote = path.join(h.root, '.sdlc', 'bin', 'sdlc-remote');
  assert.equal(read(remote), REMOTE_SRC);
  assert.equal(fs.statSync(remote).mode & 0o777, 0o755);
  assert.equal(read(path.join(h.root, '.sdlc', 'setup-version')).trim(), '1');
  assert.ok(fs.existsSync(path.join(h.root, 'ports.tsv')));
  assert.ok(fs.statSync(h.acme).isDirectory());
  assert.equal(read(h.auth), `${KEY}\n`);
  assert.equal(fs.statSync(h.auth).mode & 0o777, 0o600);
});

test('setup: mevcut ports.tsv, nginx siteleri ve authorized_keys korunur; sdlc dışı siteler raporlanır', opts, () => {
  const h = makeHost();
  fs.mkdirSync(path.join(h.nginxEtc, 'sites-enabled'), { recursive: true });
  fs.writeFileSync(path.join(h.nginxEtc, 'sites-enabled', 'eski.conf'), 'server { listen 80; }\n');
  fs.mkdirSync(h.root, { recursive: true });
  fs.writeFileSync(path.join(h.root, 'ports.tsv'), 'yelken\tdev\t20000\t20001\n');
  fs.mkdirSync(path.dirname(h.auth), { recursive: true });
  fs.writeFileSync(h.auth, 'ssh-rsa AAAAB3 mehmet@pc');
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(r.json.existing.nginxSites.includes('sites-enabled/eski.conf'), JSON.stringify(r.json.existing));
  assert.equal(read(path.join(h.nginxEtc, 'sites-enabled', 'eski.conf')), 'server { listen 80; }\n');
  assert.equal(read(path.join(h.root, 'ports.tsv')), 'yelken\tdev\t20000\t20001\n');
  assert.equal(read(h.auth), `ssh-rsa AAAAB3 mehmet@pc\n${KEY}\n`);
});

test('setup: sudoers yalnız sdlc-remote\'un komutları; visudo başarısızsa dosya yazılmaz', opts, () => {
  const h = makeHost();
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const s = read(path.join(h.sudoers, 'sdlc'));
  for (const c of ['nginx -t', 'systemctl reload nginx', `certbot certonly --webroot -w ${h.acme} -d * --non-interactive`, 'ufw status', 'ufw allow [0-9]*/tcp']) {
    assert.ok(s.includes(c), `${c} yok:\n${s}`);
  }
  assert.ok(!s.includes('ALL=(ALL) ALL'));
  assert.match(s, /^deploy ALL=\(root\) NOPASSWD: /m);
  assert.equal(fs.statSync(path.join(h.sudoers, 'sdlc')).mode & 0o777, 0o440);

  const bad = makeHost();
  const rb = runSetup(bad, { env: { SDLC_VISUDO: 'false' } });
  assert.equal(rb.code, 1);
  assert.equal(rb.json.ok, false);
  assert.match(rb.json.message, /sudoers/);
  assert.ok(!fs.existsSync(path.join(bad.sudoers, 'sdlc')));
});

test('setup: certbot hesabı varsa register planlanmaz', opts, () => {
  const h = makeHost();
  const acc = path.join(h.le, 'accounts', 'acme-v02.api.letsencrypt.org', 'directory', 'abc');
  fs.mkdirSync(acc, { recursive: true });
  fs.writeFileSync(path.join(acc, 'regr.json'), '{}');
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /certbot register/);
});

test('setup: geçersiz anahtar / e-posta / eksik argüman → ok:false, anahtar eklenmez', opts, () => {
  const h = makeHost();
  const k = runSetup(h, { key: '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n' });
  assert.equal(k.code, 1);
  assert.match(k.json.message, /public key/);
  assert.ok(!fs.existsSync(h.auth));
  const e = runSetup(h, { email: 'yok' });
  assert.equal(e.code, 1);
  assert.match(e.json.message, /e-posta/);
  const m = runSetup(h, { args: ['--email', 'a@b.c'] });
  assert.equal(m.code, 1);
  assert.match(m.json.message, /Kullanım/);
});

// ---------------------------------------------------------------- CLI

const SETUP_CMD = /^bash -s -- --email a@b\.c --pubkey-b64 [A-Za-z0-9+/=]+$/;

test('server setup (CLI): root@host, bash -s --, stdin yük; sonuç JSON + host; proje dışında çalışır', opts, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-noproj-'));
  fs.writeFileSync(path.join(cwd, 'k.pub'), `${KEY}\n`);
  const f = fakes();
  const r = await runSdlc(cwd, f, {}, 'server', ['setup', '--host', '1.2.3.4', '--email', 'a@b.c', '--key', 'k.pub']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.host, '1.2.3.4');
  assert.equal(out.ok, true);
  assert.equal(out.os, 'ubuntu-24.04');
  const calls = f.calls();
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.ok(call.args.includes('root@1.2.3.4'), JSON.stringify(call.args));
  assert.ok(call.args.includes('BatchMode=yes'));
  assert.ok(call.args.includes('StrictHostKeyChecking=accept-new'));
  assert.match(call.cmd, SETUP_CMD);
  const sent = Buffer.from(call.argv[call.argv.length - 1], 'base64').toString('utf8');
  assert.equal(sent, KEY);
  const stdin = f.stdinOf(call).toString('utf8');
  assert.match(stdin, /^SDLC_SETUP_VERSION=1$/m);
  assert.match(stdin, /^SDLC_REMOTE_B64='[A-Za-z0-9+/=]+'$/m);
  assert.equal(stdin, setupPayload());
});

test('server setup (CLI): ok:false mesajı stderr + exit 1', opts, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-noproj-'));
  fs.writeFileSync(path.join(cwd, 'k.pub'), `${KEY}\n`);
  const f = fakes();
  const r = await runSdlc(cwd, f, { FAKE_REMOTE_SETUP_RESULT: JSON.stringify({ ok: false, message: 'Desteklenmeyen sunucu: CentOS Stream 9' }) },
    'server', ['setup', '--host', '1.2.3.4', '--email', 'a@b.c', '--key', 'k.pub']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Desteklenmeyen sunucu: CentOS Stream 9/);
});

test('server setup (CLI): eksik/geçersiz argümanlar ve anahtar bulunamaması → exit 1, ssh çağrılmaz', opts, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-noproj-'));
  fs.writeFileSync(path.join(cwd, 'k.pub'), `${KEY}\n`);
  fs.writeFileSync(path.join(cwd, 'id_ed25519'), '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-home-'));
  const f = fakes();
  const run = (args, env = {}) => runSdlc(cwd, f, env, 'server', ['setup', ...args]);

  const noEmail = await run(['--host', '1.2.3.4', '--key', 'k.pub']);
  assert.equal(noEmail.status, 1);
  assert.match(noEmail.stderr, /--email/);
  const noHost = await run(['--email', 'a@b.c', '--key', 'k.pub']);
  assert.equal(noHost.status, 1);
  assert.match(noHost.stderr, /--host/);
  const badEmail = await run(['--host', '1.2.3.4', '--email', 'yok', '--key', 'k.pub']);
  assert.equal(badEmail.status, 1);
  assert.match(badEmail.stderr, /e-posta/);
  const priv = await run(['--host', '1.2.3.4', '--email', 'a@b.c', '--key', 'id_ed25519']);
  assert.equal(priv.status, 1);
  assert.match(priv.stderr, /public key/);
  const noKey = await run(['--host', '1.2.3.4', '--email', 'a@b.c'], { HOME: home });
  assert.equal(noKey.status, 1);
  assert.match(noKey.stderr, /SSH anahtarı bulunamadı/);
  assert.equal(f.calls().length, 0);

  // varsayılan: ~/.ssh/id_ed25519.pub yoksa id_rsa.pub
  fs.mkdirSync(path.join(home, '.ssh'));
  fs.writeFileSync(path.join(home, '.ssh', 'id_rsa.pub'), 'ssh-rsa AAAAB3 ahmet@laptop\n');
  const def = await run(['--host', '1.2.3.4', '--email', 'a@b.c'], { HOME: home });
  assert.equal(def.status, 0, def.stderr);
  const [call] = f.calls();
  assert.equal(Buffer.from(call.argv[call.argv.length - 1], 'base64').toString('utf8'), 'ssh-rsa AAAAB3 ahmet@laptop');
});
