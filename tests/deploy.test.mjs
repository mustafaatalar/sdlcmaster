import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git } from './helpers.mjs';
import { BRD_DOC, REMOTE_SCRIPT, fakes, liveServer, project, remoteCmds, runCli, status, win } from './deploy-fakes.mjs';
import { dnsDecision, releaseId } from '../lib/deploy.mjs';
import { shellQuote, sshArgs, sshBin } from '../lib/remote.mjs';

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
