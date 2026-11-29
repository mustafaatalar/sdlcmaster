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
    sbin: path.join(base, 'usr', 'local', 'sbin'),
  };
  fs.mkdirSync(h.bin);
  fs.writeFileSync(h.osRelease, osRelease);
  const fake = (name, body) => {
    fs.writeFileSync(path.join(h.bin, name), `#!/usr/bin/env bash\n${body}\n`);
    fs.chmodSync(path.join(h.bin, name), 0o755);
  };
  h.fake = fake;
  fake('docker', 'case "$*" in "compose version") echo "Docker Compose version v2.29.0" ;; "ps --format {{.Names}}") echo yelken-web; echo yelken-db ;; *) exit 1 ;; esac');
  fake('ss', 'printf "LISTEN 0 4096 0.0.0.0:22 0.0.0.0:*\\nLISTEN 0 511 [::]:80 [::]:*\\nLISTEN 0 511 0.0.0.0:80 0.0.0.0:*\\n"');
  // Test makinesinde visudo/sudo paketine bağımlı olmamak için doğrulama sahte.
  fake('visudo', 'exit 0');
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
    SDLC_SBIN: h.sbin,
    SDLC_VISUDO: path.join(h.bin, 'visudo'),
    SDLC_TEST_DEPLOY_USER_MISSING: '1',
    ...extra,
  });
  return h;
}

// CLI'nin gönderdiği yükün aynısını `bash -s --` stdin'ine verir (gerçek kullanım biçimi).
function runSetup(h, { email = 'a@b.c', key = KEY, env = {}, args, payload } = {}) {
  const r = spawnSync('bash', ['-s', '--', ...(args ?? ['--email', email, '--pubkey-b64', b64(key)])], {
    input: payload ?? setupPayload(),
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

// Farklı (ör. daha eski) gömülü sdlc-remote / setup sürümüyle yük üretir.
function payloadWith({ remote = REMOTE_SRC, setupVersion = '1' } = {}) {
  return setupPayload()
    .replace(/^SDLC_REMOTE_B64='.*'$/m, `SDLC_REMOTE_B64='${b64(remote)}'`)
    .replace(/^SDLC_SETUP_VERSION=1$/m, `SDLC_SETUP_VERSION=${setupVersion}`);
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
  assert.equal(fs.statSync(path.dirname(h.auth)).mode & 0o777, 0o700);
});

test('setup: var olan authorized_keys anahtar eklenmeden önce 600 yapılır ve sahipliği onarılır', opts, () => {
  const h = makeHost();
  fs.mkdirSync(path.dirname(h.auth), { recursive: true });
  fs.writeFileSync(h.auth, 'ssh-rsa AAAAB3 eski@pc\n');
  fs.chmodSync(h.auth, 0o644);
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(fs.statSync(h.auth).mode & 0o777, 0o600);
  assert.match(read(h.auth), /eski@pc/);
  assert.match(read(h.auth), new RegExp(KEY.split(' ')[1]));

  const src = read(path.join(ROOT, 'server', 'setup.sh'));
  const step = src.slice(src.indexOf('step "anahtar"'), src.indexOf('step "rapor"'));
  const chown = step.indexOf('chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH"');
  const add = step.indexOf('"$remote_file" add-key');
  assert.ok(chown >= 0 && add >= 0 && chown < add, 'anahtar eklenmeden önce chown yapılmalı');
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
  const m = /^deploy ALL=\(root\) NOPASSWD: (.+)$/m.exec(s);
  assert.ok(m, `sudoers satırı yok:\n${s}`);
  assert.deepEqual(m[1].split(', '), [
    '/usr/sbin/nginx -t',
    '/usr/bin/systemctl reload nginx',
    `${h.sbin}/sdlc-certbot`,
    '/usr/sbin/ufw status',
    `${h.sbin}/sdlc-ufw-allow`,
  ]);
  assert.ok(!s.includes('*'), `sudoers joker içeriyor:\n${s}`);
  assert.ok(!s.includes('ALL=(ALL) ALL'));
  assert.equal(fs.statSync(path.join(h.sudoers, 'sdlc')).mode & 0o777, 0o440);

  // Sarmalayıcılar: 0755, alan adı/port doğrulaması.
  for (const name of ['sdlc-certbot', 'sdlc-ufw-allow']) {
    const f = path.join(h.sbin, name);
    assert.ok(fs.existsSync(f), `${name} yok`);
    assert.equal(fs.statSync(f).mode & 0o777, 0o755);
    assert.ok(read(f).startsWith('#!'), `${name} betik değil`);
  }
  const badDomain = spawnSync(path.join(h.sbin, 'sdlc-certbot'), ['kotu alan'], { encoding: 'utf8' });
  assert.equal(badDomain.status, 2);
  assert.match(badDomain.stderr, /alan adı/i);
  const badPort = spawnSync(path.join(h.sbin, 'sdlc-ufw-allow'), ['80'], { encoding: 'utf8' });
  assert.equal(badPort.status, 2);
  assert.match(badPort.stderr, /port/i);

  const bad = makeHost();
  const rb = runSetup(bad, { env: { SDLC_VISUDO: 'false' } });
  assert.equal(rb.code, 1);
  assert.equal(rb.json.ok, false);
  assert.match(rb.json.message, /sudoers/);
  assert.ok(!fs.existsSync(path.join(bad.sudoers, 'sdlc')));
});

test('setup: certbot sarmalayıcısı iki satırlık / kontrol karakterli alan adını reddeder', opts, () => {
  const h = makeHost();
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const wrapper = path.join(h.sbin, 'sdlc-certbot');
  // grep satır satır eşleştiği için bu girdi eskiden geçebiliyordu; tüm değer sınanmalı.
  const twoLine = spawnSync(wrapper, ['ornek.com\nevil.com'], { encoding: 'utf8' });
  assert.equal(twoLine.status, 2, twoLine.stderr);
  assert.match(twoLine.stderr, /alan adı/i);
  const trailing = spawnSync(wrapper, ['ornek.com\n'], { encoding: 'utf8' });
  assert.equal(trailing.status, 2, trailing.stderr);
  assert.match(trailing.stderr, /alan adı/i);
  const control = spawnSync(wrapper, ['ornek.com\u0007'], { encoding: 'utf8' });
  assert.equal(control.status, 2, control.stderr);
  // Geçerli alan adı doğrulamadan geçmeli: certbot çağrısı yerine exit 0 koyan bir kopya ile sınanır.
  const src = read(wrapper);
  const copy = path.join(h.base, 'sdlc-certbot-kopya');
  const replaced = src.replace(/^exec .*$/m, 'exit 0');
  assert.notEqual(replaced, src, 'certbot exec satırı bulunamadı');
  fs.writeFileSync(copy, replaced);
  fs.chmodSync(copy, 0o755);
  assert.equal(spawnSync(copy, ['ornek.com'], { encoding: 'utf8' }).status, 0);
});

test('setup: deploy kullanıcısı yokken (getent çıkış 2) DRYRUN ok:true ile tamamlanır', opts, () => {
  const h = makeHost();
  h.fake('getent', 'exit 2');
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.step, undefined);
  assert.match(r.stdout, /^> plan: useradd .*deploy/m);
  assert.doesNotMatch(r.stdout, /adımında durdu/);
  assert.equal(read(h.auth), `${KEY}\n`);
});

test('setup: kısıtlayıcı umask 077 dizinleri deploy için gezilebilir bırakır', opts, () => {
  const h = makeHost();
  const r = runSetup(h, { payload: `umask 077\n${setupPayload()}` });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  for (const d of [h.root, path.join(h.root, '.sdlc'), path.join(h.root, '.sdlc', 'bin')]) {
    assert.equal(fs.statSync(d).mode & 0o777, 0o755, `${d} deploy tarafından gezilemiyor`);
  }
  const remote = path.join(h.root, '.sdlc', 'bin', 'sdlc-remote');
  assert.equal(fs.statSync(remote).mode & 0o777, 0o755);
  assert.equal(read(h.auth), `${KEY}\n`);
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

// ---------------------------------------------------------------- dayanıklılık

test('setup: stdin okuyan komut betiğin kalanını yemez; son JSON yine gelir', opts, () => {
  const h = makeHost();
  // Betiğin gövdesindeki ilk say satırından önce stdin okuyan bir komut ekle. main() sarmalı olmadan
  // bu komut bash -s'in henüz ayrıştırmadığı satırları yutar ve betik yarıda kalır.
  const payload = setupPayload().replace(
    'say "İşletim sistemi: $OS"',
    'head -n 1 > /dev/null || true\nsay "İşletim sistemi: $OS"',
  );
  assert.notEqual(payload, setupPayload(), 'test enjeksiyonu uygulanmadı');
  const r = runSetup(h, { payload });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.match(r.stdout, /^> plan: certbot register /m);
});

test('setup: Docker var ama compose yok → net hata, paketlere dokunulmaz', opts, () => {
  const h = makeHost();
  h.fake('docker', 'case "$*" in "compose version") exit 1 ;; *) exit 0 ;; esac');
  const r = runSetup(h);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.json.message, /compose/i);
  assert.match(r.json.message, /dokunulmad/);
  assert.doesNotMatch(r.stdout, /docker-ce/);
  assert.doesNotMatch(r.stdout, /apt-get .*docker/);
});

test('setup: Docker Compose 2.24 altındaysa durur, paketlere dokunmaz', opts, () => {
  const h = makeHost();
  h.fake('docker', 'case "$*" in "compose version") echo "Docker Compose version v2.20.1" ;; "ps --format {{.Names}}") exit 0 ;; *) exit 0 ;; esac');
  const r = runSetup(h);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.json.message, /2\.24/);
  assert.match(r.json.message, /compose/i);
  assert.doesNotMatch(r.stdout, /docker-ce/);
  assert.doesNotMatch(r.stdout, /^> plan: apt-get .*docker/m);
});

test('setup: Docker Compose 2.24 ve üstü kabul edilir', opts, () => {
  const h = makeHost();
  h.fake('docker', 'case "$*" in "compose version") echo "Docker Compose version v2.24.0" ;; "ps --format {{.Names}}") exit 0 ;; *) exit 0 ;; esac');
  const r = runSetup(h);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
});

test('setup: zorlanan adım hatası son satırda {"ok":false,"step":…} üretir', opts, () => {
  const h = makeHost();
  const r = runSetup(h, { env: { SDLC_SETUP_FAIL_STEP: 'paketler' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.step, 'paketler');
  assert.match(r.json.message, /paketler.*adımında/);

  // setup-version en sonda yazılır: anahtar adımında duran kurulum sürüm dosyası bırakmaz.
  const h2 = makeHost();
  const r2 = runSetup(h2, { env: { SDLC_SETUP_FAIL_STEP: 'anahtar' } });
  assert.equal(r2.code, 1);
  assert.equal(r2.json.step, 'anahtar');
  assert.ok(!fs.existsSync(path.join(h2.root, '.sdlc', 'setup-version')), 'setup-version erken yazılmış');
});

test('setup: visudo yoksa sudo paketi planlanır (DRYRUN)', opts, () => {
  const h = makeHost();
  const r = runSetup(h, { env: { SDLC_VISUDO: path.join(h.bin, 'visudo-yok') } });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /^> plan: apt-get install -y sudo$/m);
});

test("setup: daha eski eklenti sürümü sdlc-remote ve setup-version'ı düşürmez", opts, () => {
  const h = makeHost();
  const first = runSetup(h);
  assert.equal(first.code, 0, first.stdout + first.stderr);
  const remote = path.join(h.root, '.sdlc', 'bin', 'sdlc-remote');
  const versionFile = path.join(h.root, '.sdlc', 'setup-version');
  assert.equal(read(versionFile).trim(), '1');
  fs.appendFileSync(remote, '# yeni sürüm işareti\n');
  const oldRemote = REMOTE_SRC.replace('SDLC_REMOTE_VERSION=1', 'SDLC_REMOTE_VERSION=0');
  const r = runSetup(h, { payload: payloadWith({ remote: oldRemote, setupVersion: '0' }) });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.skipped.sort(), ['sdlc-remote', 'setup-version']);
  assert.match(read(remote), /# yeni sürüm işareti/);
  assert.equal(read(versionFile).trim(), '1');
});

test('setup.sh: json_words glob genişletmez; chown -R yok', opts, () => {
  const src = read(path.join(ROOT, 'server', 'setup.sh'));
  const fn = /json_words\(\) \{(.|\n)*?\n\}/.exec(src);
  assert.ok(fn, 'json_words bulunamadı');
  assert.match(fn[0], /set -f/);
  assert.doesNotMatch(src, /chown\s+-R/);
});

test('setup.sh: nginx include etkinliği nginx -T çıktısından doğrulanır (SIGPIPE yok); certbot yenileme deploy-hook taşır', opts, () => {
  const src = read(path.join(ROOT, 'server', 'setup.sh'));
  // Çıktı önce değişkene alınır; `nginx -T | grep -q` pipefail altında 141 (SIGPIPE) dönebilirdi.
  assert.match(src, /nginx_out=\$\(nginx -T 2>&1 < \/dev\/null\)/);
  assert.match(src, /case "\$nginx_out" in\s*\n\s*\*sdlc-sites\*\)/);
  assert.match(src, /nginx yapılandırması geçersiz: \$nginx_first/);
  assert.doesNotMatch(src, /nginx -T 2> \/dev\/null \| grep/);
  assert.match(src, /conf\.d\/\*\.conf/);
  assert.match(src, /--deploy-hook "systemctl reload nginx"/);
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

test('server setup (CLI): adım + mesaj + son çıktı; bağlantı koparsa dropped gibi davranır', opts, async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-noproj-'));
  fs.writeFileSync(path.join(cwd, 'k.pub'), `${KEY}\n`);
  const f = fakes();
  const result = JSON.stringify({ ok: false, step: 'sudoers', message: "Kurulum 'sudoers' adımında durdu (satır 42)." });
  const r = await runSdlc(cwd, f, { FAKE_REMOTE_SETUP_RESULT: result, FAKE_REMOTE_SETUP_LINES: '> plan: apt-get update|> plan: sudo' },
    'server', ['setup', '--host', '1.2.3.4', '--email', 'a@b.c', '--key', 'k.pub']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sudoers/);
  assert.match(r.stderr, /adımında durdu/);
  assert.match(r.stderr, /> plan: sudo/);

  const f2 = fakes();
  const d = await runSdlc(cwd, f2, { FAKE_SSH_DROP_SETUP: '1' },
    'server', ['setup', '--host', '1.2.3.4', '--email', 'a@b.c', '--key', 'k.pub']);
  assert.equal(d.status, 1);
  assert.match(d.stderr, /bağlantı.*koptu/i);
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
