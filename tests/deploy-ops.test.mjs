import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { git } from './helpers.mjs';
import { BRD_DOC, fakes, liveServer, project, remoteCmds, runCli, runSdlc, status, win } from './deploy-fakes.mjs';

const RC = '/srv/projects/.sdlc/bin/sdlc-remote';
const FAST = { SDLC_HEALTH_TIMEOUT: '0.3', SDLC_HEALTH_INTERVAL: '0.05' };

// Verilen durum koduyla yanıt veren yerel sunucu (yalnız /__sdlc/release sha döner).
async function server(code, sha = 'x') {
  const s = http.createServer((q, r) => {
    if (q.url === '/__sdlc/release') r.end(JSON.stringify({ sha }));
    else {
      r.statusCode = code;
      r.end('x');
    }
  });
  await new Promise((res) => s.listen(0, '127.0.0.1', res));
  return { url: `http://127.0.0.1:${s.address().port}`, close: () => new Promise((res) => s.close(res)) };
}

const pending = (head, url, verified = false) => JSON.stringify({
  ok: true, current: `20261129-000000-${head.slice(0, 7)}`, previous: null, verified, url, log: [],
});

test('deploy --status: uzak status çıktısı + project', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_URL: 'http://x' }, '--status');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.current, '20261129-000000-abcdef1');
  assert.equal(out.project, 'deneme');
  assert.ok(remoteCmds(f).includes(`${RC} status deneme`));
  assert.ok(remoteCmds(f).some((c) => c.includes('setup-version')), 'betik sürümü denetlenir');
});

test('deploy --status: iş branch\'inden de çalışır; uzak hata mesajla çıkar', { skip: win }, async () => {
  const { dir } = project();
  git(dir, 'checkout', '-b', 'cr/002-rapor');
  const f = fakes();
  const ok = await runCli(dir, f, {}, '--status');
  assert.equal(ok.status, 0, ok.stderr);
  const bad = await runCli(dir, f, { FAKE_REMOTE_STATUS: '{"ok":false,"message":"Proje yok."}' }, '--status');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Proje yok\./);
});

test('deploy --verify: doğrulama geçer → confirm, Canlıda (dev) commit + push', { skip: win }, async () => {
  const { dir, bare } = project();
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  const live = await liveServer(head);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending(head, live.url) }, '--verify');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.verified, true);
    assert.deepEqual(out.live, ['BRD-001']);
    assert.ok(remoteCmds(f).includes(`${RC} confirm deneme`));
    assert.ok(!remoteCmds(f).some((c) => c.includes('rollback')));
    assert.equal(status(dir, BRD_DOC), 'Canlıda (dev)');
    assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'docs: BRD-001 canlıda (dev)');
    assert.equal(git(bare, 'rev-parse', 'main').trim(), git(dir, 'rev-parse', 'HEAD').trim());
  } finally {
    await live.close();
  }
});

test('deploy --verify: zaten doğrulanmış sürümde exit 1, confirm yok', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending('abcdef1', 'http://x', true) }, '--verify');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /doğrulanmayı bekleyen sürüm yok/);
  assert.ok(!remoteCmds(f).some((c) => c.includes('confirm')));
});

test('deploy --verify: doğrulama geçmezse exit 1, geri almaz, --rollback önerir', { skip: win }, async () => {
  const { dir } = project();
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  const live = await liveServer('0000000000000000000000000000000000000000');
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending(head, live.url) }, '--verify');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /deploy edilen commit değil/);
    assert.match(r.stderr, /sdlc deploy --rollback/);
    assert.ok(!remoteCmds(f).some((c) => c.includes('confirm') || c.includes('rollback')));
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
  } finally {
    await live.close();
  }
});

test('deploy --verify: main dışında doğrulama + confirm çalışır, durumlar güncellenmez ve söylenir', { skip: win }, async () => {
  const { dir } = project();
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  git(dir, 'checkout', '-b', 'cr/002-rapor');
  const live = await liveServer(head);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending(head, live.url) }, '--verify');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.verified, true);
    assert.equal(out.statusesUpdated, false);
    assert.deepEqual(out.live, []);
    assert.match(out.note, /main/);
    assert.ok(remoteCmds(f).includes(`${RC} confirm deneme`));
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
  } finally {
    await live.close();
  }
});

test('deploy --rollback: app-only, sağlıklıysa { current, dbRestored: false }', { skip: win }, async () => {
  const { dir } = project();
  const live = await server(200);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { ...FAST, FAKE_URL: live.url }, '--rollback');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { current: '20261128-000000-abcdef1', dbRestored: false });
    assert.ok(remoteCmds(f).includes(`${RC} rollback deneme --app-only`));
  } finally {
    await live.close();
  }
});

test('deploy --rollback: açılmazsa exit 1 ve --with-db önerilir', { skip: win }, async () => {
  const { dir } = project();
  const live = await server(500);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { ...FAST, FAKE_URL: live.url, FAKE_REMOTE_STATUS: pending('abcdef1', live.url) }, '--rollback');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Uygulama önceki sürüme döndü ama açılmadı/);
    assert.match(r.stderr, /sdlc deploy --rollback --with-db/);
    assert.ok(remoteCmds(f).includes(`${RC} rollback deneme --app-only`));
  } finally {
    await live.close();
  }
});

test('deploy --rollback: sunucu previousHealthy:false derse de aynı uyarı', { skip: win }, async () => {
  const { dir } = project();
  const live = await server(200);
  const f = fakes();
  try {
    const rb = JSON.stringify({ ok: true, current: 'r1', dbRestored: false, previousHealthy: false, message: 'm' });
    const r = await runCli(dir, f, { ...FAST, FAKE_URL: live.url, FAKE_REMOTE_ROLLBACK: rb }, '--rollback');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--with-db/);
  } finally {
    await live.close();
  }
});

test('deploy --rollback: uzak hata (önceki sürüm yok) mesajla çıkar', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, { ...FAST, FAKE_URL: 'http://127.0.0.1:1', FAKE_REMOTE_ROLLBACK: '{"ok":false,"message":"Geri dönülecek önceki sürüm yok."}' }, '--rollback');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Geri dönülecek önceki sürüm yok\./);
});

test('deploy --rollback: ilk deploy kapatıldığında mesajı ve firstDeploy bilgisini gösterir', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const rb = JSON.stringify({ ok: true, current: null, dbRestored: false, previousHealthy: null, firstDeploy: true, message: 'İlk deploy başarısız, ortam kapatıldı.' });
  const r = await runCli(dir, f, { ...FAST, FAKE_REMOTE_ROLLBACK: rb }, '--rollback');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { current: null, dbRestored: false, firstDeploy: true, message: 'İlk deploy başarısız, ortam kapatıldı.' });
  assert.ok(!remoteCmds(f).some((c) => c.includes('status ')), 'kapalı ortam için sağlık/status çağrılmamalı');
});

test('deploy --rollback --with-db: bayraksız uzak rollback, veritabanı dahil', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, FAST, '--rollback', '--with-db');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { current: '20261128-000000-abcdef1', dbRestored: true, backup: 'x', backupDate: 'y' });
  const cmds = remoteCmds(f);
  assert.ok(cmds.includes(`${RC} rollback deneme`));
  assert.ok(!cmds.some((c) => c.includes('--app-only')));
});

test('deploy --backup-info: uzak çıktı olduğu gibi', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const r = await runCli(dir, f, {}, '--backup-info');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { ok: true, backup: 'db-20261128.sql.gz', date: '2026-11-28 10:00' });
  assert.ok(remoteCmds(f).includes(`${RC} backup-info deneme`));
});

test('deploy: işlem bayrağı verilmezse ve deploy.host yoksa net hata', { skip: win }, async () => {
  const { dir } = project({ host: null });
  const f = fakes();
  const r = await runCli(dir, f, {}, '--status');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /deploy\.host/);
  assert.equal(f.calls().length, 0);
});

test('env set: secrets.env içeriği stdin ile gider, değer çıktıda geçmez', { skip: win }, async () => {
  const { dir } = project();
  fs.writeFileSync(path.join(dir, '.sdlc', 'secrets.env'), 'API_KEY=gizli123\n');
  const f = fakes();
  const r = await runSdlc(dir, f, {}, 'env', ['set']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { keys: ['API_KEY'] });
  assert.ok(!r.stdout.includes('gizli123') && !r.stderr.includes('gizli123'));
  const call = f.calls().find((c) => c.cmd === `${RC} env-set deneme`);
  assert.ok(call, remoteCmds(f).join('\n'));
  assert.equal(f.stdinOf(call).toString('utf8'), 'API_KEY=gizli123\n');
});

test('env set: secrets.env gitignore\'da değilse göndermeden durur ve init --upgrade önerir', { skip: win }, async () => {
  const { dir } = project();
  fs.writeFileSync(path.join(dir, '.sdlc', 'secrets.env'), 'API_KEY=gizli123\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  const f = fakes();
  const r = await runSdlc(dir, f, {}, 'env', ['set']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sdlc init --upgrade/);
  assert.match(r.stderr, /gitignore|ignore/);
  assert.equal(f.calls().length, 0);
  assert.ok(!r.stdout.includes('gizli123') && !r.stderr.includes('gizli123'));
});

test('env set: dosya yoksa ve uzak hata verirse exit 1; bilinmeyen alt eylem seçenekleri listeler', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const none = await runSdlc(dir, f, {}, 'env', ['set']);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /Gizli değerler dosyası yok: \.sdlc\/secrets\.env/);
  assert.equal(f.calls().length, 0);

  fs.writeFileSync(path.join(dir, '.sdlc', 'secrets.env'), 'A=b\n');
  const bad = await runSdlc(dir, f, { FAKE_REMOTE_ENVSET: '{"ok":false,"message":"Geçersiz satır."}' }, 'env', ['set']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Geçersiz satır\./);

  const unk = await runSdlc(dir, f, {}, 'env', ['sil']);
  assert.equal(unk.status, 1);
  assert.match(unk.stderr, /set/);
  const none2 = await runSdlc(dir, f, {}, 'server', []);
  assert.equal(none2.status, 1);
  assert.match(none2.stderr, /add-key/);
});

test('server add-key: dosya içeriği stdin ile gider → { added }', { skip: win }, async () => {
  const { dir } = project();
  fs.writeFileSync(path.join(dir, 'k.pub'), 'ssh-ed25519 AAAAC3 ahmet@laptop\n');
  const f = fakes();
  const r = await runSdlc(dir, f, {}, 'server', ['add-key', 'k.pub']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { added: true });
  const call = f.calls().find((c) => c.cmd === `${RC} add-key`);
  assert.ok(call, remoteCmds(f).join('\n'));
  assert.equal(f.stdinOf(call).toString('utf8'), 'ssh-ed25519 AAAAC3 ahmet@laptop\n');

  const missing = await runSdlc(dir, f, {}, 'server', ['add-key', 'yok.pub']);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /yok\.pub/);
  const noArg = await runSdlc(dir, f, {}, 'server', ['add-key']);
  assert.equal(noArg.status, 1);
  assert.match(noArg.stderr, /add-key <dosya>/);
});

test('deploy --verify: sunucudaki sürüm local main ucu değilse durumlar işaretlenmez, commit yok', { skip: win }, async () => {
  const { dir } = project();
  const old = git(dir, 'rev-parse', 'HEAD').trim();
  fs.writeFileSync(path.join(dir, 'yeni.txt'), 'x');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'sonraki iş');
  git(dir, 'push', 'origin', 'main');
  const before = git(dir, 'rev-parse', 'HEAD').trim();
  const live = await liveServer(old);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending(old, live.url) }, '--verify');
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.verified, true);
    assert.equal(out.statusesUpdated, false);
    assert.deepEqual(out.live, []);
    assert.ok(remoteCmds(f).includes(`${RC} confirm deneme`));
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
    assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), before);
  } finally {
    await live.close();
  }
});

test('deploy --verify: main origin/main ile aynı değilse durumlar işaretlenmez', { skip: win }, async () => {
  const { dir } = project();
  const head = git(dir, 'rev-parse', 'HEAD').trim();
  git(dir, 'reset', '--hard', 'HEAD~1');
  git(dir, 'push', '-f', 'origin', 'main');
  git(dir, 'reset', '--hard', head);
  const live = await liveServer(head);
  const f = fakes();
  try {
    const r = await runCli(dir, f, { FAKE_REMOTE_STATUS: pending(head, live.url) }, '--verify');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).statusesUpdated, false);
    assert.equal(status(dir, BRD_DOC), 'Geliştirmede');
  } finally {
    await live.close();
  }
});

test('deploy --rollback --with-db: previousHealthy:false sessiz başarı değildir', { skip: win }, async () => {
  const { dir } = project();
  const f = fakes();
  const rb = JSON.stringify({ ok: true, current: 'r1', dbRestored: true, backup: 'b', backupDate: 'd', previousHealthy: false, message: 'm' });
  const r = await runCli(dir, f, { FAKE_REMOTE_ROLLBACK: rb }, '--rollback', '--with-db');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /veritabanı dahil/);
  assert.match(r.stderr, /önceki sürüm açılmadı/);
});
