import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { makeServer, makeTar, releaseId, runRemote, deploy, SERVER_IP, SCRIPT } from './remote/harness.mjs';

const win = process.platform === 'win32';
const opts = { skip: win ? 'bash betiği testleri Windows\'ta çalışmaz' : false };

function confPath(srv, proj) {
  return path.join(srv.nginxDir, `${proj}-dev.conf`);
}

test('--version tek satır 1', opts, () => {
  const srv = makeServer();
  const r = runRemote(srv, ['--version']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout, '1\n');
});

test('ilk deploy başarılı: port, ports.tsv, nginx, release.json, state', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id = releaseId(1, sha);
  const r = deploy(srv, 'deneme', id, tar);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.ok(r.lines.some((l) => l.startsWith('> ')), 'ilerleme satırı yok');
  const j = r.json;
  assert.equal(j.ok, true);
  assert.equal(j.release, id);
  assert.ok(j.port >= 20000 && j.port <= 29999, `port ${j.port}`);
  assert.equal(j.url, `http://${SERVER_IP}:${j.port}`);
  assert.equal(j.https, false);
  assert.equal(j.dns, 'tanımsız');
  assert.equal(j.cert, null);
  assert.equal(j.verified, false);

  const tsv = fs.readFileSync(path.join(srv.root, 'ports.tsv'), 'utf8').trim().split('\n');
  assert.equal(tsv.length, 1);
  const [p, e, internal, external] = tsv[0].split('\t');
  assert.deepEqual([p, e, Number(external)], ['deneme', 'dev', j.port]);
  assert.notEqual(internal, external);

  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  assert.match(conf, new RegExp(`listen ${j.port};`));
  assert.match(conf, /location = \/__sdlc\/release/);
  assert.match(conf, new RegExp(`proxy_pass http://127\\.0\\.0\\.1:${internal}`));

  const env = srv.envDir('deneme');
  const rel = JSON.parse(fs.readFileSync(path.join(env, 'current', 'release.json'), 'utf8'));
  assert.equal(rel.sha, sha);
  assert.equal(rel.release, id);
  assert.equal(rel.by, 'Test Kullanici');
  assert.ok(rel.date);

  const ov = fs.readFileSync(path.join(env, 'releases', id, 'sdlc.override.yml'), 'utf8');
  assert.equal(ov, `services:\n  web:\n    ports:\n      - "127.0.0.1:${internal}:8080"\n`);
  assert.equal(fs.readlinkSync(path.join(env, 'releases', id, '.env')), path.join(env, '.env'));
  assert.equal((fs.statSync(path.join(env, '.env')).mode & 0o777).toString(8), '600');

  const st = srv.state('deneme');
  assert.deepEqual(st, {
    current: id, previous: null, verified: false, ports: { internal: Number(internal), external: j.port }, url: j.url, health: '/',
  });
  assert.equal(srv.current('deneme'), id);
  assert.match(fs.readFileSync(path.join(env, 'deploy.log'), 'utf8'), new RegExp(`\\t${id}\\tTest Kullanici\\tbaşarılı\\n$`));
  assert.ok(!fs.existsSync(path.join(env, '.lock')), 'kilit kaldırılmamış');
  assert.match(srv.dockerLogText(), /compose -p deneme-dev .*build/);
  assert.match(srv.dockerLogText(), /compose -p deneme-dev .*up -d --remove-orphans/);
});

test('ikinci deploy: aynı port, previous, db yedeği', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  const id2 = releaseId(2, sha);
  const env = { FAKE_HAS_DB: '1' };
  const r1 = deploy(srv, 'deneme', id1, tar, { env });
  assert.equal(r1.code, 0, r1.stdout);
  srv.setVerified('deneme');
  const r2 = deploy(srv, 'deneme', id2, tar, { env });
  assert.equal(r2.code, 0, r2.stdout);
  assert.equal(r2.json.port, r1.json.port);
  const st = srv.state('deneme');
  assert.equal(st.current, id2);
  assert.equal(st.previous, id1);
  assert.equal(st.verified, false);
  const envDir = srv.envDir('deneme');
  assert.equal(path.basename(fs.readlinkSync(path.join(envDir, 'previous'))), id1);
  const dump = path.join(envDir, 'backups', `${id2}.dump`);
  assert.ok(fs.existsSync(dump), 'yedek yok');
  assert.ok(fs.statSync(dump).size > 0);
  assert.equal((fs.statSync(dump).mode & 0o777).toString(8), '600', 'yedek dünyaya açık');
  assert.equal((fs.statSync(path.join(envDir, 'backups')).mode & 0o777).toString(8), '700', 'backups dizini dünyaya açık');
  // nginx worker'ı (www-data) current/release.json'a geçebilmeli: proje ve ortam dizini 711 (geçiş var,
  // listeleme yok). Sürüm dizini 755, release.json 644.
  const projDir = path.dirname(envDir);
  assert.equal((fs.statSync(projDir).mode & 0o777).toString(8), '711', 'proje dizini nginx için gezilemiyor');
  assert.equal((fs.statSync(envDir).mode & 0o777).toString(8), '711', 'ortam dizini nginx için gezilemiyor');
  const relDir = path.join(envDir, 'releases', id2);
  assert.equal((fs.statSync(relDir).mode & 0o777).toString(8), '755', 'sürüm dizini nginx için okunamıyor');
  assert.equal((fs.statSync(path.join(relDir, 'release.json')).mode & 0o777).toString(8), '644', 'release.json nginx tarafından okunamıyor');
  assert.match(srv.dockerLogText(), /exec -T db sh -c pg_dump -U "\$POSTGRES_USER" -Fc "\$POSTGRES_DB"/);
  assert.ok(!fs.existsSync(path.join(envDir, 'backups', `${id1}.dump`)), 'ilk deploy yedek almamalı');
  assert.equal(fs.readFileSync(path.join(srv.root, 'ports.tsv'), 'utf8').trim().split('\n').length, 1);
});

test('ikinci proje farklı port alır, ilk projenin nginx dosyası değişmez', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r1 = deploy(srv, 'deneme', releaseId(1, sha), tar);
  assert.equal(r1.code, 0, r1.stdout);
  const before = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  const r2 = deploy(srv, 'diger', releaseId(2, sha), tar);
  assert.equal(r2.code, 0, r2.stdout);
  assert.notEqual(r2.json.port, r1.json.port);
  assert.equal(fs.readFileSync(confPath(srv, 'deneme'), 'utf8'), before);
  const ports = fs.readFileSync(path.join(srv.root, 'ports.tsv'), 'utf8').trim().split('\n')
    .flatMap((l) => l.split('\t').slice(2));
  assert.equal(new Set(ports).size, 4, 'portlar çakışıyor');
});

test('dinlenen portlar atlanır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { env: { FAKE_LISTEN: '20000 20001 20002' } });
  assert.equal(r.code, 0, r.stdout);
  const st = srv.state('deneme');
  assert.deepEqual(st.ports, { internal: 20003, external: 20004 });
});

test('build başarısız: stage build, çalışan sürüme dokunulmaz', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar, { env: { FAKE_HAS_DB: '1' } }).code, 0);
  srv.setVerified('deneme');
  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  srv.clearLogs();
  const id2 = releaseId(2, sha);
  const r = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HAS_DB: '1', FAKE_BUILD_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.stage, 'build');
  assert.equal(r.json.rolledBack, false);
  assert.equal(r.json.firstDeploy, false);
  assert.equal(srv.current('deneme'), id1);
  const log = srv.dockerLogText();
  assert.doesNotMatch(log, / down/);
  assert.doesNotMatch(log, /pg_restore/);
  assert.doesNotMatch(log, / up /);
  assert.equal(fs.readFileSync(confPath(srv, 'deneme'), 'utf8'), conf);
  assert.equal(srv.state('deneme').verified, true);
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), 'releases', id2)), 'başarısız sürüm klasörü kalmış');
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), '.lock')));
});

test('sağlık başarısız (ikinci deploy): otomatik geri dönüş, veritabanı geri yüklenir', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar, { env: { FAKE_HAS_DB: '1' } }).code, 0);
  srv.setVerified('deneme');
  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  srv.clearLogs();
  const id2 = releaseId(2, sha);
  const r = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HAS_DB: '1', FAKE_HEALTH: '500' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.stage, 'health');
  assert.equal(r.json.rolledBack, true);
  assert.equal(r.json.firstDeploy, false);
  assert.match(r.json.message, /geri dönüldü/);
  assert.equal(r.json.previousHealthy, false, 'global 500: önceki sürüm de sağlıksız');
  const log = srv.dockerLogText().split('\n');
  const restoreIdx = log.findIndex((l) => /pg_restore --clean --if-exists/.test(l));
  assert.ok(restoreIdx >= 0, 'pg_restore yok');
  const prevUp = log.findIndex((l, i) => i > restoreIdx && l.includes(`releases/${id1}/`) && / up -d --remove-orphans/.test(l));
  assert.ok(prevUp > restoreIdx, 'önceki sürümle up yok');
  assert.equal(srv.current('deneme'), id1);
  const st = srv.state('deneme');
  assert.equal(st.current, id1);
  assert.equal(st.verified, true);
  assert.equal(fs.readFileSync(confPath(srv, 'deneme'), 'utf8'), conf);
  assert.match(fs.readFileSync(path.join(srv.envDir('deneme'), 'deploy.log'), 'utf8'), new RegExp(`${id2}\\tTest Kullanici\\tbaşarısız:health`));
});

test('sağlık başarısız, önceki sürüm sağlıklı: rolledBack:true, previousHealthy:true', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar, { env: { FAKE_HAS_DB: '1' } }).code, 0);
  srv.setVerified('deneme');
  srv.clearLogs();
  const id2 = releaseId(2, sha);
  // Zaman aşımı 0: her sağlık beklemesi tek curl çağrısı yapar → yeni sürüm 500, önceki sürüm 200.
  const r = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HAS_DB: '1', SDLC_HEALTH_TIMEOUT: '0', FAKE_HEALTH_SEQ: '500,200' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'health');
  assert.equal(r.json.rolledBack, true);
  assert.equal(r.json.previousHealthy, true);
  assert.doesNotMatch(r.json.message, /sağlık kontrolünden geçmedi/);
  assert.match(srv.dockerLogText(), /pg_restore --clean --if-exists/);
  assert.equal(fs.readFileSync(srv.healthCount, 'utf8').trim(), '2');
  assert.equal(srv.current('deneme'), id1);
  assert.equal(srv.state('deneme').verified, true);
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), 'releases', id2)), 'durdurulan sürüm klasörü kalmış');
});

test('önceki sürüm hazırlanamazsa yeni sürüm çalışır kalır: klasör korunur, current yeni, verified:false', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar).code, 0);
  srv.setVerified('deneme');
  srv.clearLogs();
  const id2 = releaseId(2, sha);
  const r = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HEALTH: '500', FAKE_BUILD_FAIL_FOR: `releases/${id1}/` } });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'health');
  assert.equal(r.json.rolledBack, false);
  assert.equal(r.json.previousHealthy, null);
  assert.match(r.json.message, /çalışmaya devam ediyor/);
  assert.doesNotMatch(srv.dockerLogText(), / down/);
  const envDir = srv.envDir('deneme');
  assert.ok(fs.existsSync(path.join(envDir, 'releases', id2, 'sdlc.override.yml')), 'çalışan sürümün klasörü silinmiş');
  assert.equal(srv.current('deneme'), id2);
  const st = srv.state('deneme');
  assert.equal(st.current, id2);
  assert.equal(st.previous, id1);
  assert.equal(st.verified, false);
  const r2 = deploy(srv, 'deneme', releaseId(3, sha), tar);
  assert.equal(r2.json.stage, 'lock');
  assert.match(r2.json.message, /doğrulanmadı/);
});

test('ilk deploy başarısız ve down da başarısız: klasör korunur, current yeni, verified:false', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id = releaseId(1, sha);
  const r = deploy(srv, 'deneme', id, tar, { env: { FAKE_HEALTH: '500', FAKE_DOWN_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.firstDeploy, true);
  assert.equal(r.json.rolledBack, false);
  assert.ok(fs.existsSync(path.join(srv.envDir('deneme'), 'releases', id)));
  assert.equal(srv.current('deneme'), id);
  assert.equal(srv.state('deneme').verified, false);
});

test('istemci bağlantısı koparsa deploy tutarlı biçimde biter ve çıktı dosyaya yazılır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const tarFile = path.join(srv.base, 'in.tar');
  fs.writeFileSync(tarFile, tar);
  const run = (id, extraEnv = {}) => spawnSync('bash', ['-c',
    `bash "${SCRIPT}" deploy deneme ${id} --service web --port 8080 --health / --by T < "${tarFile}" | head -c 1 > /dev/null`],
  { env: srv.env(extraEnv), encoding: 'utf8' });
  const id1 = releaseId(1, sha);
  run(id1);
  const envDir = srv.envDir('deneme');
  assert.equal(srv.current('deneme'), id1);
  assert.equal(srv.state('deneme').verified, false);
  assert.ok(!fs.existsSync(path.join(envDir, '.lock')), 'kilit kalmış');
  const out = fs.readFileSync(path.join(envDir, `deploy-${id1}.out`), 'utf8').trim().split('\n');
  assert.ok(out.some((l) => l.startsWith('> ')));
  assert.equal(JSON.parse(out[out.length - 1]).ok, true);
  // Koparken sağlık başarısız: yine de geri dönüş tamamlanır.
  srv.setVerified('deneme');
  const id2 = releaseId(2, sha);
  run(id2, { FAKE_HEALTH: '500' });
  assert.equal(srv.current('deneme'), id1);
  const out2 = fs.readFileSync(path.join(envDir, `deploy-${id2}.out`), 'utf8').trim().split('\n');
  const j = JSON.parse(out2[out2.length - 1]);
  assert.equal(j.ok, false);
  assert.equal(j.rolledBack, true);
  assert.match(fs.readFileSync(path.join(envDir, 'deploy.log'), 'utf8'), new RegExp(`${id2}\\tT\\tbaşarısız:health`));
});

test('geri yükleme başarısızsa rolledBack:false ve mesaj', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  assert.equal(deploy(srv, 'deneme', releaseId(1, sha), tar, { env: { FAKE_HAS_DB: '1' } }).code, 0);
  srv.setVerified('deneme');
  const r = deploy(srv, 'deneme', releaseId(2, sha), tar, { env: { FAKE_HAS_DB: '1', FAKE_HEALTH: '500', FAKE_RESTORE_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'health');
  assert.equal(r.json.rolledBack, false);
  assert.match(r.json.message, /tamamlanamadı/);
  assert.ok(fs.existsSync(path.join(srv.envDir('deneme'), 'backups', `${releaseId(2, sha)}.dump`)), 'yedek silinmemeli');
});

test('sağlık başarısız (ilk deploy): ortam kapatılır, nginx dosyası yok', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { env: { FAKE_HEALTH: '500' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.equal(r.json.stage, 'health');
  assert.equal(r.json.firstDeploy, true);
  assert.equal(r.json.rolledBack, false);
  assert.ok(!fs.existsSync(confPath(srv, 'deneme')));
  assert.match(srv.dockerLogText(), / down/);
  assert.equal(srv.current('deneme'), null);
  assert.ok(!fs.existsSync(path.join(srv.envDir('deneme'), 'state.json')));
});

test('verified:false iken deploy: stage lock, doğrulanmadı', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  assert.equal(deploy(srv, 'deneme', releaseId(1, sha), tar).code, 0);
  srv.clearLogs();
  const r = deploy(srv, 'deneme', releaseId(2, sha), tar);
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'lock');
  assert.match(r.json.message, /doğrulanmadı/);
  assert.equal(srv.dockerLogText(), '');
});

test('canlı başka deploy kilidi: stage lock; ölü pid kilidi devralınır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const lock = path.join(srv.envDir('deneme'), '.lock');
  fs.mkdirSync(lock, { recursive: true });
  fs.writeFileSync(path.join(lock, 'pid'), String(process.pid));
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar);
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'lock');
  assert.match(r.json.message, /başka bir deploy sürüyor/);
  assert.ok(fs.existsSync(lock), 'başkasının kilidi silinmiş');
  fs.writeFileSync(path.join(lock, 'pid'), '999999');
  const r2 = deploy(srv, 'deneme', releaseId(1, sha), tar);
  assert.equal(r2.code, 0, r2.stdout);
  assert.ok(!fs.existsSync(lock));
});

test('yedek alınamazsa stage backup, hiçbir şey değişmez', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar, { env: { FAKE_HAS_DB: '1' } }).code, 0);
  srv.setVerified('deneme');
  srv.clearLogs();
  const id2 = releaseId(2, sha);
  const r = deploy(srv, 'deneme', id2, tar, { env: { FAKE_HAS_DB: '1', FAKE_DUMP_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'backup');
  assert.equal(r.json.rolledBack, false);
  assert.equal(srv.current('deneme'), id1);
  assert.doesNotMatch(srv.dockerLogText(), /build/);
  const envDir = srv.envDir('deneme');
  assert.ok(!fs.existsSync(path.join(envDir, 'backups', `${id2}.dump`)));
  assert.ok(!fs.existsSync(path.join(envDir, 'releases', id2)));
});

test('başka nginx dosyasında aynı server_name: stage nginx, o dosya değişmez', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const other = path.join(srv.nginxEtc, 'sites-enabled', 'yelken');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  const content = 'server {\n    listen 80;\n    server_name ornek.com www.ornek.com;\n}\n';
  fs.writeFileSync(other, content);
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { extraArgs: ['--domain', 'ornek.com', '--https'] });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'nginx');
  assert.ok(r.json.message.includes(other), r.json.message);
  assert.equal(fs.readFileSync(other, 'utf8'), content);
  assert.ok(!fs.existsSync(confPath(srv, 'deneme')));
});

test('başka nginx dosyasında aynı dış port: stage nginx', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const other = path.join(srv.nginxEtc, 'conf.d', 'eski.conf');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, 'server {\n    listen 20001;\n}\n');
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar);
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'nginx');
  assert.ok(r.json.message.includes(other), r.json.message);
});

test('nginx -t başarısız: eski dosya geri konur, otomatik geri dönüş', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const id1 = releaseId(1, sha);
  assert.equal(deploy(srv, 'deneme', id1, tar).code, 0);
  srv.setVerified('deneme');
  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  const r = deploy(srv, 'deneme', releaseId(2, sha), tar, { env: { FAKE_NGINX_FAIL: '1' } });
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'nginx');
  assert.equal(r.json.rolledBack, true);
  assert.equal(fs.readFileSync(confPath(srv, 'deneme'), 'utf8'), conf);
  assert.equal(srv.current('deneme'), id1);
});

test('domain + https, sertifika alınır: 443 ve yönlendirme', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { extraArgs: ['--domain', 'ornek.com', '--https'] });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.url, 'https://ornek.com');
  assert.equal(r.json.https, true);
  assert.equal(r.json.dns, 'ok');
  assert.equal(r.json.cert, 'alındı');
  const sudo = srv.sudoLogText();
  assert.match(sudo, /\/usr\/local\/sbin\/sdlc-certbot ornek\.com/);
  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  assert.match(conf, /listen 443 ssl;/);
  assert.match(conf, /server_name ornek\.com;/);
  assert.match(conf, /return 301 https:\/\/\$host\$request_uri;/);
  assert.match(conf, /\.well-known\/acme-challenge/);
  assert.equal((conf.match(/location = \/__sdlc\/release/g) || []).length, 2);
  // ikinci deploy: sertifika var, certbot yeniden çağrılmaz
  srv.setVerified('deneme');
  srv.clearLogs();
  const r2 = deploy(srv, 'deneme', releaseId(2, sha), tar, { extraArgs: ['--domain', 'ornek.com', '--https'] });
  assert.equal(r2.code, 0, r2.stdout);
  assert.equal(r2.json.cert, 'var');
  assert.doesNotMatch(srv.sudoLogText(), /certbot/);
});

test('domain + https, certbot başarısız: ok, cert alınamadı, http adresi', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, {
    extraArgs: ['--domain', 'ornek.com', '--https'],
    env: { FAKE_CERTBOT_FAIL: '1' },
  });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.cert, 'alınamadı');
  assert.equal(r.json.https, false);
  assert.equal(r.json.url, 'http://ornek.com');
  const conf = fs.readFileSync(confPath(srv, 'deneme'), 'utf8');
  assert.doesNotMatch(conf, /443/);
  assert.match(conf, /server_name ornek\.com;/);
  assert.match(conf, /location = \/__sdlc\/release/);
});

test('domain var, https yok: dış port, dns yok; ufw etkinse izin', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { extraArgs: ['--domain', 'ornek.com'], env: { FAKE_UFW: 'active' } });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.json.dns, 'yok');
  assert.equal(r.json.cert, null);
  assert.equal(r.json.url, `http://${SERVER_IP}:${r.json.port}`);
  assert.match(srv.sudoLogText(), new RegExp(`/usr/local/sbin/sdlc-ufw-allow ${r.json.port}`));
});

test('ufw etkin değilse izin eklenmez', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), tar, { env: { FAKE_UFW: 'inactive' } });
  assert.equal(r.code, 0, r.stdout);
  assert.doesNotMatch(srv.sudoLogText(), /ufw allow/);
});

test('7 başarılı deploy sonrası 5 sürüm ve 5 yedek kalır', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  for (let i = 1; i <= 7; i++) {
    const r = deploy(srv, 'deneme', releaseId(i, sha), tar, { env: { FAKE_HAS_DB: '1' } });
    assert.equal(r.code, 0, r.stdout);
    srv.setVerified('deneme');
  }
  const envDir = srv.envDir('deneme');
  const rels = fs.readdirSync(path.join(envDir, 'releases')).sort();
  assert.equal(rels.length, 5);
  assert.deepEqual(rels, [3, 4, 5, 6, 7].map((i) => releaseId(i, sha)));
  assert.equal(fs.readdirSync(path.join(envDir, 'backups')).length, 5);
  assert.equal(fs.readdirSync(envDir).filter((f) => /^deploy-.*\.out$/.test(f)).length, 5);
  assert.equal(fs.readFileSync(path.join(envDir, 'deploy.log'), 'utf8').trim().split('\n').length, 7);
});

test('geçersiz argümanlar: ok:false JSON ve exit 1', opts, () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const bad = runRemote(srv, ['deploy', '../x', releaseId(1, sha), '--service', 'web', '--port', '8080', '--health', '/', '--by', 'a'], { input: tar });
  assert.equal(bad.code, 1);
  assert.equal(bad.json.ok, false);
  const unk = runRemote(srv, ['bilinmez']);
  assert.equal(unk.code, 1);
  assert.equal(unk.json.ok, false);
});

test('tar bozuksa stage unpack', opts, () => {
  const srv = makeServer();
  const { sha } = makeTar();
  const r = deploy(srv, 'deneme', releaseId(1, sha), 'bu bir tar degil');
  assert.equal(r.code, 1);
  assert.equal(r.json.stage, 'unpack');
});

// stdin'i hiç kapatılmayan bir boruyla betiği çalıştırır; { code, json, ms }.
function runOpenStdin(srv, args, env = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    const c = spawn('bash', [SCRIPT, ...args], { env: srv.env(env), stdio: ['pipe', 'pipe', 'pipe'] });
    c.stdin.on('error', () => {});
    c.stdin.write('yarım arşiv');
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.on('close', (code) => {
      const lines = out.split('\n').filter(Boolean);
      let json = null;
      try {
        json = JSON.parse(lines[lines.length - 1]);
      } catch {
        json = null;
      }
      c.stdin.destroy();
      resolve({ code, json, ms: Date.now() - start, out });
    });
  });
}

test('stdin kapanmasa da betik asılı kalmaz: argüman hatası stdin okumaz, erken deploy_fail süre sınırlı tüketir', opts, async () => {
  const srv = makeServer();
  const { tar, sha } = makeTar();
  const bad = await runOpenStdin(srv, ['deploy', '../x', releaseId(1, sha), '--service', 'web', '--port', '8080', '--health', '/', '--by', 'a'], { SDLC_DRAIN_TIMEOUT: '60' });
  assert.equal(bad.code, 1);
  assert.equal(bad.json.ok, false);
  assert.ok(bad.ms < 10000, `argüman hatası ${bad.ms} ms sürdü`);

  assert.equal(deploy(srv, 'deneme', releaseId(1, sha), tar).code, 0);
  const locked = await runOpenStdin(srv, ['deploy', 'deneme', releaseId(2, sha), '--service', 'web', '--port', '8080', '--health', '/', '--by', 'a'], { SDLC_DRAIN_TIMEOUT: '1' });
  assert.equal(locked.code, 1);
  assert.equal(locked.json.stage, 'lock', locked.out);
  assert.ok(locked.ms < 10000, `kilit hatası ${locked.ms} ms sürdü`);
});
