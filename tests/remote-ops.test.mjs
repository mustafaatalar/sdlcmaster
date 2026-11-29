import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeServer, makeTar, releaseId, runRemote, deploy } from './remote/harness.mjs';

const win = process.platform === 'win32';
const opts = { skip: win ? 'bash betiği testleri Windows\'ta çalışmaz' : false };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

// İki başarılı deploy: ikincisi doğrulanmamış (verified:false) kalır — kabul testi başarısız olunca
// dizüstünün geri aldığı durum.
function twoDeploys(env = {}) {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  const id2 = releaseId(2, sha);
  const r1 = deploy(srv, 'deneme', id1, tar, { env });
  assert.equal(r1.code, 0, r1.stdout);
  srv.setVerified('deneme');
  const r2 = deploy(srv, 'deneme', id2, tar, { env });
  assert.equal(r2.code, 0, r2.stdout);
  srv.clearLogs();
  return { srv, tar, sha, id1, id2, url: r2.json.url };
}

const DB = { FAKE_HAS_DB: '1' };

// ---------------------------------------------------------------- rollback

test('rollback --app-only: veritabanı geri yüklenmez, önceki sürüme dönülür', opts, () => {
  const { srv, id1, id2 } = twoDeploys(DB);
  const before = srv.state('deneme');
  const r = runRemote(srv, ['rollback', 'deneme', '--app-only'], { env: DB });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(
    { ...r.json, message: undefined },
    { ok: true, current: id1, dbRestored: false, backup: null, backupDate: null, previousHealthy: true, message: undefined },
  );
  assert.match(r.json.message, new RegExp(id1));
  const log = srv.dockerLogText();
  assert.doesNotMatch(log, /pg_restore/);
  assert.match(log, new RegExp(`releases/${id2}/.* down --remove-orphans`));
  assert.match(log, new RegExp(`releases/${id1}/.* up -d --remove-orphans`));
  assert.equal(srv.current('deneme'), id1);
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), 'previous')), 'previous bağı kalmış');
  assert.deepEqual(srv.state('deneme'), { ...before, current: id1, previous: null, verified: true });
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), '.lock')));
});

test('rollback (bayraksız): yedekten veritabanı geri yüklenir, yedek kimliği ve tarihi', opts, () => {
  const { srv, id1, id2 } = twoDeploys(DB);
  const dump = path.join(srv.envDir('deneme'), 'backups', `${id2}.dump`);
  const r = runRemote(srv, ['rollback', 'deneme'], { env: DB });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.current, id1);
  assert.equal(r.json.dbRestored, true);
  assert.equal(r.json.backup, id2);
  assert.match(r.json.backupDate, ISO);
  const mtime = Math.floor(fs.statSync(dump).mtimeMs / 1000);
  assert.equal(Date.parse(r.json.backupDate) / 1000, mtime);
  assert.equal(r.json.previousHealthy, true);
  const log = srv.dockerLogText().split('\n');
  const down = log.findIndex((l) => l.includes(`releases/${id2}/`) && / down /.test(l));
  const restore = log.findIndex((l) => /pg_restore --clean --if-exists/.test(l));
  assert.ok(down >= 0 && restore > down, 'önce yeni sürüm durmalı, sonra geri yükleme');
  assert.ok(log[restore].includes(`releases/${id1}/`));
  const st = srv.state('deneme');
  assert.equal(st.current, id1);
  assert.equal(st.previous, null);
  assert.equal(st.verified, true);
  assert.match(fs.readFileSync(path.join(srv.envDir('deneme'), 'deploy.log'), 'utf8'), new RegExp(`\\t${id1}\\t.*geri alındı`));
});

test('rollback: previous yoksa ilk deploy ortamı kapatılır, sonra yeni deploy kabul edilir', opts, () => {
  const srv = makeServer();
  const none = runRemote(srv, ['rollback', 'deneme']);
  assert.equal(none.code, 1);
  assert.equal(none.json.ok, false);
  assert.match(none.json.message, /Geri dönülecek önceki sürüm yok\./);
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar).code, 0);
  srv.clearLogs();
  const r = runRemote(srv, ['rollback', 'deneme', '--app-only']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.firstDeploy, true);
  assert.equal(r.json.current, null);
  assert.equal(r.json.dbRestored, false);
  assert.equal(r.json.message, 'İlk deploy başarısız, ortam kapatıldı.');
  assert.match(srv.dockerLogText(), new RegExp(`releases/${id1}/.* down --remove-orphans`));
  assert.match(srv.sudoLogText(), /nginx -t/);
  assert.match(srv.sudoLogText(), /systemctl reload nginx/);
  assert.ok(!fs.existsSync(path.join(srv.nginxDir, 'deneme-dev.conf')), 'nginx dosyası kaldırılmadı');
  assert.equal(srv.current('deneme'), null);
  const st = srv.state('deneme');
  assert.equal(st.current, null);
  assert.equal(st.previous, null);
  assert.equal(st.verified, true);
  assert.match(fs.readFileSync(path.join(srv.envDir('deneme'), 'deploy.log'), 'utf8'), /ortam kapatıldı/);
  const d = deploy(srv, 'deneme', releaseId(2, sha), tar);
  assert.equal(d.code, 0, d.stdout + d.stderr);
  assert.equal(srv.current('deneme'), releaseId(2, sha));
});

test('rollback: ilk deploy keep_new_running sonrası elle kapatılır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  const first = deploy(srv, 'deneme', id1, tar, { env: { FAKE_HEALTH: '500', FAKE_DOWN_FAIL: '1' } });
  assert.equal(first.code, 1);
  assert.match(first.json.message, /çalışmaya devam ediyor/);
  assert.equal(srv.current('deneme'), id1);
  assert.equal(srv.state('deneme').verified, false);
  srv.clearLogs();
  const r = runRemote(srv, ['rollback', 'deneme']);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.firstDeploy, true);
  assert.equal(r.json.current, null);
  assert.match(r.json.message, /ortam kapatıldı/);
  assert.match(srv.dockerLogText(), new RegExp(`releases/${id1}/.* down --remove-orphans`));
  assert.ok(!fs.existsSync(path.join(srv.nginxDir, 'deneme-dev.conf')), 'nginx dosyası kaldırılmadı');
  assert.equal(srv.state('deneme').verified, true);
  const d = deploy(srv, 'deneme', releaseId(2, sha), tar);
  assert.equal(d.code, 0, d.stdout + d.stderr);
});

test('rollback: db var ama yedek yoksa ok:false, hiçbir şey değişmez', opts, () => {
  const { srv, id2 } = twoDeploys(DB);
  fs.rmSync(path.join(srv.envDir('deneme'), 'backups', `${id2}.dump`));
  const before = srv.state('deneme');
  const r = runRemote(srv, ['rollback', 'deneme'], { env: DB });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.message, 'Bu sürüm için veritabanı yedeği yok.');
  assert.doesNotMatch(srv.dockerLogText(), / down| up /);
  assert.equal(srv.current('deneme'), id2);
  assert.deepEqual(srv.state('deneme'), before);
});

test('rollback (bayraksız), projede db yok: yalnız uygulama, dbRestored:false', opts, () => {
  const { srv, id1 } = twoDeploys();
  const r = runRemote(srv, ['rollback', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.current, id1);
  assert.equal(r.json.dbRestored, false);
  assert.equal(r.json.backup, null);
  assert.doesNotMatch(srv.dockerLogText(), /pg_restore/);
});

test('rollback: önceki sürüm hazırlanamazsa çalışan sürüm değişmez (ok:false, previousHealthy:null)', opts, () => {
  const { srv, id1, id2 } = twoDeploys(DB);
  const before = srv.state('deneme');
  const r = runRemote(srv, ['rollback', 'deneme'], { env: { ...DB, FAKE_BUILD_FAIL_FOR: `releases/${id1}/` } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.current, id2);
  assert.equal(r.json.dbRestored, false);
  assert.equal(r.json.previousHealthy, null);
  assert.match(r.json.message, new RegExp(`${id2}.*çalışıyor`));
  assert.doesNotMatch(srv.dockerLogText(), / down|pg_restore/);
  assert.equal(srv.current('deneme'), id2);
  assert.deepEqual(srv.state('deneme'), before);
});

test('rollback: önceki sürüm sağlıksızsa geri dönüş yine tamamlanır, previousHealthy:false', opts, () => {
  const { srv, id1 } = twoDeploys(DB);
  const r = runRemote(srv, ['rollback', 'deneme', '--app-only'], { env: { ...DB, FAKE_HEALTH: '500' } });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.current, id1);
  assert.equal(r.json.previousHealthy, false);
  assert.match(r.json.message, /sağlık kontrolünden geçmedi/);
  assert.equal(srv.current('deneme'), id1);
  assert.equal(srv.state('deneme').verified, true);
});

test('rollback: yeni sürüm durdurulduktan sonra başarısızsa ok:false, çalışan sürüm yok, deploy kapalı', opts, () => {
  const { srv, tar, sha, id1, id2 } = twoDeploys(DB);
  srv.setVerified('deneme');
  const r = runRemote(srv, ['rollback', 'deneme'], { env: { ...DB, FAKE_UP_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.current, null);
  assert.equal(r.json.previousHealthy, null);
  assert.match(r.json.message, /çalışan sürüm yok/);
  const st = srv.state('deneme');
  assert.equal(st.current, id2);
  assert.equal(st.previous, id1);
  assert.equal(st.verified, false);
  assert.ok(fs.existsSync(path.join(srv.envDir('deneme'), 'backups', `${id2}.dump`)), 'yedek silinmemeli');
  const d = deploy(srv, 'deneme', releaseId(3, sha), tar);
  assert.equal(d.json.stage, 'lock');
});

test('rollback: otomatik geri dönüş yarım kaldıysa (yeni sürüm çalışır, verified:false) elle geri alınır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  const id2 = releaseId(2, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar).code, 0);
  srv.setVerified('deneme');
  const f = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HEALTH: '500', FAKE_BUILD_FAIL_FOR: `releases/${id1}/` } });
  assert.match(f.json.message, /çalışmaya devam ediyor/);
  srv.clearLogs();
  const r = runRemote(srv, ['rollback', 'deneme', '--app-only']);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.current, id1);
  assert.equal(r.json.previousHealthy, true);
  assert.match(srv.dockerLogText(), new RegExp(`releases/${id2}/.* down`));
  const st = srv.state('deneme');
  assert.equal(st.current, id1);
  assert.equal(st.previous, null);
  assert.equal(st.verified, true);
  assert.equal(st.health, '/');
  assert.equal(deploy(srv, 'deneme', releaseId(3, sha), tar).code, 0);
});

test('rollback: başka işlem kilidi tutarken ok:false', opts, () => {
  const { srv, id2 } = twoDeploys();
  const lock = path.join(srv.envDir('deneme'), '.lock');
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, 'pid'), String(process.pid));
  const r = runRemote(srv, ['rollback', 'deneme']);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.json.message, /sürüyor/);
  assert.equal(srv.current('deneme'), id2);
  assert.ok(fs.existsSync(lock));
});

test('rollback: bilinmeyen seçenek ok:false', opts, () => {
  const { srv, id2 } = twoDeploys();
  const r = runRemote(srv, ['rollback', 'deneme', '--hepsi']);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(srv.current('deneme'), id2);
});

// ---------------------------------------------------------------- confirm

test('confirm: verified:false → true, sonra deploy açılır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar).code, 0);
  const before = srv.state('deneme');
  assert.equal(before.verified, false);
  assert.equal(deploy(srv, 'deneme', releaseId(2, sha), tar).json.stage, 'lock');
  const r = runRemote(srv, ['confirm', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true });
  assert.deepEqual(srv.state('deneme'), { ...before, verified: true });
  const d = deploy(srv, 'deneme', releaseId(3, sha), tar);
  assert.equal(d.code, 0, d.stdout);
});

test('confirm: deploy edilmiş sürüm yoksa ok:false', opts, () => {
  const srv = makeServer();
  const r = runRemote(srv, ['confirm', 'deneme']);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
});

// ---------------------------------------------------------------- status

test('status: ortam yoksa current:null', opts, () => {
  const srv = makeServer();
  const r = runRemote(srv, ['status', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true, current: null });
});

test('status: sürümler, doğrulama, adres ve son 5 günlük satırı', opts, () => {
  const { srv, tar, sha, id1, id2, url } = twoDeploys();
  let r = runRemote(srv, ['status', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.current, id2);
  assert.equal(r.json.previous, id1);
  assert.equal(r.json.verified, false);
  assert.equal(r.json.url, url);
  assert.equal(r.json.log.length, 2);
  assert.match(r.json.log[1], new RegExp(`${id2}\\tTest Kullanici\\tbaşarılı$`));
  for (let i = 3; i <= 6; i++) {
    srv.setVerified('deneme');
    assert.equal(deploy(srv, 'deneme', releaseId(i, sha), tar).code, 0);
  }
  r = runRemote(srv, ['status', 'deneme']);
  assert.equal(r.json.log.length, 5);
  assert.match(r.json.log[4], new RegExp(releaseId(6, sha)));
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), '.lock')));
});

// ---------------------------------------------------------------- backup-info

test('backup-info: yedek yoksa null, varsa çalışan sürümün yedeği ve tarihi', opts, () => {
  const srv = makeServer();
  let r = runRemote(srv, ['backup-info', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true, backup: null, date: null });
  const { srv: s2, id2 } = twoDeploys(DB);
  r = runRemote(s2, ['backup-info', 'deneme']);
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.backup, id2);
  assert.match(r.json.date, ISO);
  const dump = path.join(s2.envDir('deneme'), 'backups', `${id2}.dump`);
  assert.equal(Date.parse(r.json.date) / 1000, Math.floor(fs.statSync(dump).mtimeMs / 1000));
  const { srv: s3 } = twoDeploys();
  assert.deepEqual(runRemote(s3, ['backup-info', 'deneme']).json, { ok: true, backup: null, date: null });
  // Yedek dosyası var ama geri dönülecek önceki sürüm yok: yedek bildirilmez.
  fs.unlinkSync(path.join(s2.envDir('deneme'), 'previous'));
  assert.ok(fs.existsSync(dump));
  assert.deepEqual(runRemote(s2, ['backup-info', 'deneme']).json, { ok: true, backup: null, date: null });
});

// ---------------------------------------------------------------- env-set

test('env-set: anahtarlar eklenir/güncellenir, izin 600, değerler çıktıda yok', opts, () => {
  const srv = makeServer();
  const envFile = path.join(srv.envDir('deneme'), '.env');
  const r = runRemote(srv, ['env-set', 'deneme'], { input: 'A=1\nB=x y\n#c\n\n' });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true, keys: ['A', 'B'] });
  assert.ok(!r.stdout.includes('x y'));
  assert.equal((fs.statSync(envFile).mode & 0o777).toString(8), '600');
  // env-set de proje/ortam dizinlerini nginx'in geçebileceği biçimde (711) bırakır.
  const envDir = srv.envDir('deneme');
  assert.equal((fs.statSync(path.dirname(envDir)).mode & 0o777).toString(8), '711');
  assert.equal((fs.statSync(envDir).mode & 0o777).toString(8), '711');
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'A=1\nB=x y\n');
  const r2 = runRemote(srv, ['env-set', 'deneme'], { input: 'A=2\n' });
  assert.equal(r2.code, 0, r2.stdout);
  assert.deepEqual(r2.json, { ok: true, keys: ['A'] });
  const text = fs.readFileSync(envFile, 'utf8');
  assert.equal(text.match(/^A=/gm).length, 1);
  assert.match(text, /^A=2$/m);
  assert.match(text, /^B=x y$/m);
  assert.equal((fs.statSync(envFile).mode & 0o777).toString(8), '600');
  // deploy .env'i korur ve sürüme bağlar
  const { tar, sha } = makeTar();
  const id = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id, tar).code, 0);
  assert.equal(fs.readFileSync(path.join(srv.envDir('deneme'), 'releases', id, '.env'), 'utf8'), text);
});

test('env-set: yalnız yorum/boş satır girdisi .env dosyasını bayt bayt değiştirmez', opts, () => {
  const srv = makeServer();
  const envFile = path.join(srv.envDir('deneme'), '.env');
  fs.mkdirSync(srv.envDir('deneme'), { recursive: true });
  const content = '# yorum1\nA=1\n\n# yorum2\nB=2\nA=3\n';
  fs.writeFileSync(envFile, content, { mode: 0o600 });
  const r = runRemote(srv, ['env-set', 'deneme'], { input: '#sadece yorum\n\n' });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true, keys: [] });
  assert.equal(fs.readFileSync(envFile, 'utf8'), content);
  // Yorum ve boş satırlar bir güncellemede de korunur.
  assert.equal(runRemote(srv, ['env-set', 'deneme'], { input: 'B=9\n' }).code, 0);
  assert.equal(fs.readFileSync(envFile, 'utf8'), '# yorum1\nA=1\n\n# yorum2\nB=9\nA=3\n');
});

test('env-set: geçersiz anahtar ok:false, dosya değişmez, değer yazılmaz', opts, () => {
  const srv = makeServer();
  const envFile = path.join(srv.envDir('deneme'), '.env');
  assert.equal(runRemote(srv, ['env-set', 'deneme'], { input: 'A=1\n' }).code, 0);
  const r = runRemote(srv, ['env-set', 'deneme'], { input: 'C=gizli-deger\n1A=2\n' });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.ok(!r.stdout.includes('gizli-deger'));
  assert.equal(fs.readFileSync(envFile, 'utf8'), 'A=1\n');
  const r2 = runRemote(srv, ['env-set', 'deneme'], { input: 'esittir-yok-gizli\n' });
  assert.equal(r2.json.ok, false);
  assert.ok(!r2.stdout.includes('esittir-yok-gizli'));
});

// ---------------------------------------------------------------- add-key

test('add-key: aynı anahtar iki kez → added true sonra false, tek satır; dizin 700, dosya 600', opts, () => {
  const srv = makeServer();
  const auth = path.join(srv.base, 'home', '.ssh', 'authorized_keys');
  const env = { SDLC_AUTH_KEYS: auth };
  const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyDataExampleKeyData0123456789 ayse@dizustu';
  const r = runRemote(srv, ['add-key'], { input: `${key}\n`, env });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.json, { ok: true, added: true });
  const r2 = runRemote(srv, ['add-key'], { input: `${key}\n`, env });
  assert.deepEqual(r2.json, { ok: true, added: false });
  assert.equal(fs.readFileSync(auth, 'utf8'), `${key}\n`);
  assert.equal((fs.statSync(auth).mode & 0o777).toString(8), '600');
  assert.equal((fs.statSync(path.dirname(auth)).mode & 0o777).toString(8), '700');
  const ecdsa = 'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTY=';
  assert.deepEqual(runRemote(srv, ['add-key'], { input: ecdsa, env }).json, { ok: true, added: true });
  assert.equal(fs.readFileSync(auth, 'utf8'), `${key}\n${ecdsa}\n`);
});

test('add-key: geçersiz anahtar ok:false, dosyaya yazılmaz', opts, () => {
  const srv = makeServer();
  const auth = path.join(srv.base, 'auth_keys');
  const env = { SDLC_AUTH_KEYS: auth };
  const r = runRemote(srv, ['add-key'], { input: 'merhaba\n', env });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  const two = runRemote(srv, ['add-key'], { input: 'ssh-ed25519 AAAA a\nssh-ed25519 BBBB b\n', env });
  assert.equal(two.json.ok, false);
  assert.ok(!fs.existsSync(auth) || fs.readFileSync(auth, 'utf8') === '');
});

test('add-key: var olan .ssh dizini 0755 olsa da 700 yapılır', opts, () => {
  const srv = makeServer();
  const dir = path.join(srv.base, 'home2', '.ssh');
  const auth = path.join(dir, 'authorized_keys');
  fs.mkdirSync(dir, { recursive: true });
  fs.chmodSync(dir, 0o755);
  const r = runRemote(srv, ['add-key'], { input: 'ssh-ed25519 AAAA test@x\n', env: { SDLC_AUTH_KEYS: auth } });
  assert.equal(r.code, 0, r.stdout);
  assert.equal((fs.statSync(dir).mode & 0o777).toString(8), '700');
  assert.equal((fs.statSync(auth).mode & 0o777).toString(8), '600');
});
