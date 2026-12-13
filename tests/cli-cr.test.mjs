import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git, addIndexRow, bothDocsScenario, crDocText } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });
const json = (r) => {
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

function project() {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  // Mevcut sistem: baseline doldurulmuş, new-cr açılabilir.
  fs.writeFileSync(path.join(dir, 'docs', 'analysis', 'baseline', '00-sistem-ozeti.md'), '# Sistem Özeti\n\nMevcut sistem.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'şablonlar');
  return dir;
}

function withOrigin(dir) {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-u', 'origin', 'main');
  return bare;
}

const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

function writeFile(dir, rel, text) {
  const file = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

test('new-cr: ardışık numara, doküman ve INDEX satırı', () => {
  const dir = project();
  const a = json(sdlc(dir, 'new-cr', '--title', 'Sipariş İndirimi'));
  assert.deepEqual(a, { kind: 'cr', number: '001ma', branch: 'cr/001ma-siparis-indirimi', docPath: 'docs/analysis/cr/CR-001ma-siparis-indirimi.md' });
  assert.equal(git(dir, 'branch', '--show-current').trim(), a.branch);
  const doc = read(dir, a.docPath);
  assert.match(doc, /^# CR-001ma — Sipariş İndirimi$/m);
  assert.match(doc, /^Durum: Taslak$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| CR-001ma \| Sipariş İndirimi \| Taslak \| \d{4}-\d{2}-\d{2} \|/);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'cr 1');
  git(dir, 'checkout', 'main');
  const b = json(sdlc(dir, 'new-cr', '--title', 'İkinci'));
  assert.equal(b.number, '002ma');
});

test('new-cr: kirli dizinde, başlıksız ve boş sluglı başlıkta hata', () => {
  const dir = project();
  assert.equal(sdlc(dir, 'new-cr').status, 1);
  assert.equal(sdlc(dir, 'new-cr', '--title', '???').status, 1);
  fs.writeFileSync(path.join(dir, 'kirli.txt'), 'x');
  const r = sdlc(dir, 'new-cr', '--title', 'Abc');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /kaydedilmemiş/);
});

test('new-cr: SDLC olmayan projede hata', () => {
  const dir = makeTempRepo({ sdlc: false });
  const r = sdlc(dir, 'new-cr', '--title', 'Abc');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sdlc init/);
});

test('new-cr: uzak yalnız cr/004-z varken 005ma verir', () => {
  const dir = project();
  const bare = withOrigin(dir);
  git(dir, 'checkout', '-b', 'cr/004-z');
  git(dir, 'push', 'origin', 'cr/004-z');
  git(dir, 'checkout', 'main');
  git(dir, 'branch', '-D', 'cr/004-z');
  assert.equal(json(sdlc(dir, 'new-cr', '--title', 'Yeni')).number, '005ma');
  assert.ok(bare);
});

test('new-cr: fetch ile gelen uzak cr/006-y varken 007ma verir', () => {
  const dir = project();
  const bare = withOrigin(dir);
  git(dir, 'checkout', '-b', 'cr/004-z');
  git(dir, 'push', 'origin', 'cr/004-z');
  git(dir, 'checkout', 'main');
  git(dir, 'branch', '-D', 'cr/004-z');
  // başka bir kopya uzak depoya yeni dal ekler; yerel kopya fetch ile görmeli
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-other-'));
  git(other, 'clone', bare, 'k');
  const k = path.join(other, 'k');
  git(k, 'config', 'user.name', 'X');
  git(k, 'config', 'user.email', 'x@example.com');
  git(k, 'checkout', '-b', 'cr/006-y');
  git(k, 'push', 'origin', 'cr/006-y');
  const r = json(sdlc(dir, 'new-cr', '--title', 'Yeni'));
  assert.equal(r.number, '007ma');
});

test('approve: doküman ve INDEX güncellenir; main ve geçersiz durumda hata', () => {
  const dir = project();
  const outside = sdlc(dir, 'approve');
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /Onay yalnızca bir CR, BRD veya BF branch'inde verilebilir\./);
  assert.match(outside.stderr, /Bir CR, BRD veya BF branch'ine \(cr\/NNN-ad, brd\/NNN-ad ya da bf\/NNN-ad; kişi kodlu: cr\/016ma-ad\) geçin\./);
  json(sdlc(dir, 'new-cr', '--title', 'Onay Deneme'));
  const r = json(sdlc(dir, 'approve'));
  assert.equal(r.number, '001ma');
  assert.equal(r.status, 'Onaylandı');
  assert.equal(r.approver, 'Test Kullanici');
  const doc = read(dir, 'docs/analysis/cr/CR-001ma-onay-deneme.md');
  assert.match(doc, /^Durum: Onaylandı$/m);
  assert.match(doc, /^Onaylayan: Test Kullanici$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| CR-001ma \| Onay Deneme \| Onaylandı \|/);

  assert.equal(sdlc(dir, 'set-status', '--status', 'Bozuk').status, 1);
  assert.deepEqual(json(sdlc(dir, 'set-status', '--status', 'Geliştirmede')), { kind: 'cr', number: '001ma', status: 'Geliştirmede' });
  assert.match(read(dir, 'docs/analysis/cr/CR-001ma-onay-deneme.md'), /^Onaylayan: Test Kullanici$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| CR-001ma \| Onay Deneme \| Geliştirmede \|/);
});

test('approve: Taslak olmayan CR yeniden onaylanamaz, doküman değişmez', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Tekrar Onay'));
  json(sdlc(dir, 'approve'));
  const docRel = 'docs/analysis/cr/CR-001ma-tekrar-onay.md';
  const again = sdlc(dir, 'approve');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /CR-001ma zaten onaylı \(durum: Onaylandı\)\./);

  json(sdlc(dir, 'set-status', '--status', 'Geliştirmede'));
  const before = read(dir, docRel);
  const r = sdlc(dir, 'approve');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /CR-001ma zaten onaylı \(durum: Geliştirmede\)\./);
  assert.equal(read(dir, docRel), before);
});

test('status: CR branch ve main', () => {
  const dir = project();
  const noDesign = { exists: false, source: null, status: null, from: null };
  assert.deepEqual(json(sdlc(dir, 'status')), { project: 'deneme', branch: 'main', cr: null, design: noDesign });
  json(sdlc(dir, 'new-cr', '--title', 'Durum'));
  assert.deepEqual(json(sdlc(dir, 'status')), {
    project: 'deneme',
    branch: 'cr/001ma-durum',
    cr: { kind: 'cr', prefix: 'CR', number: '001ma', docPath: 'docs/analysis/cr/CR-001ma-durum.md', status: 'Taslak' },
    design: noDesign,
  });
});

function crReady(dir, title = 'Birlestir') {
  const r = json(sdlc(dir, 'new-cr', '--title', title));
  json(sdlc(dir, 'approve'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'cr');
  return r;
}

test('merge: Taslak CR reddedilir', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Taslak'));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'cr');
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /onaylanmadan/);
});

test('merge: onaylı CR, başarılı test -> main merge commit', () => {
  const dir = project();
  const { branch } = crReady(dir);
  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  assert.equal(r.pushed, false);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
  assert.equal(git(dir, 'rev-parse', '--short', 'HEAD').trim(), r.commit);
  assert.equal(git(dir, 'rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').length, 3);
  assert.ok(git(dir, 'branch', '--merged', 'main').includes(branch));
});

test('merge: uzak varsa main push edilir', () => {
  const dir = project();
  const bare = withOrigin(dir);
  crReady(dir);
  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.pushed, true);
  assert.equal(git(bare, 'rev-parse', '--short', 'main').trim(), r.commit);
});

test('merge: test başarısızsa geri alınır ve branch\'e dönülür', () => {
  const dir = project();
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.testCommand = 'node -e "console.log(\'KIRIK\'); process.exit(1)"';
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  git(dir, 'commit', '-am', 'kırık test');
  const { branch } = crReady(dir);
  const before = git(dir, 'rev-parse', 'main').trim();
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Testler başarısız, birleştirme geri alındı\./);
  assert.match(r.stderr, /KIRIK/);
  assert.equal(git(dir, 'rev-parse', 'main').trim(), before);
  assert.equal(git(dir, 'branch', '--show-current').trim(), branch);
});

test('merge: çakışmada abort, branch\'e dönüş, dosyalar listelenir', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Cakisma'));
  json(sdlc(dir, 'approve'));
  fs.writeFileSync(path.join(dir, 'README.md'), 'dal\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'dal');
  git(dir, 'checkout', 'main');
  fs.writeFileSync(path.join(dir, 'README.md'), 'main\n');
  git(dir, 'commit', '-am', 'main');
  git(dir, 'checkout', 'cr/001ma-cakisma');
  const before = git(dir, 'rev-parse', 'main').trim();
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Çakışma var: README\.md/);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/001ma-cakisma');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), before);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('merge: push başarısızsa exit 1 ve yerelde tamamlandı mesajı', () => {
  const dir = project();
  const bare = withOrigin(dir);
  crReady(dir);
  const hook = path.join(bare, 'hooks', 'pre-receive');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /yerelde tamamlandı/);
});

test('merge: testCommand ORIG_HEAD\'i oynatsa da geri alma main\'i eski haline getirir', () => {
  const dir = project();
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.testCommand = 'git update-ref ORIG_HEAD HEAD && exit 1';
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
  git(dir, 'commit', '-am', 'kırık test');
  const { branch } = crReady(dir);
  const before = git(dir, 'rev-parse', 'main').trim();
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /birleştirme geri alındı/);
  assert.equal(git(dir, 'rev-parse', 'main').trim(), before);
  assert.equal(git(dir, 'branch', '--show-current').trim(), branch);
});

test('merge: Türkçe dosya adlı çakışma düz UTF-8 listelenir', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Turkce'));
  json(sdlc(dir, 'approve'));
  fs.writeFileSync(path.join(dir, 'çakışma.txt'), 'dal\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'dal');
  git(dir, 'checkout', 'main');
  fs.writeFileSync(path.join(dir, 'çakışma.txt'), 'main\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'main');
  git(dir, 'checkout', 'cr/001ma-turkce');
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Çakışma var: çakışma\.txt/);
});

const INDEX_HEADER = [
  '# İş Analizleri Dizini',
  '',
  '| No | Başlık | Durum | Tarih | Etkilenen modüller |',
  '|---|---|---|---|---|',
];

function writeIndex(dir, rows) {
  fs.writeFileSync(path.join(dir, 'docs/analysis/INDEX.md'), [...INDEX_HEADER, ...rows, ''].join('\n'));
}

test('set-status: aynı kimlikli INDEX satırlarında işin başlığına göre günceller', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-indirim.md', 'CR-016 — İndirim');
  writeIndex(dir, [
    '| CR-016 | Rapor | Onaylandı | 2026-12-13 | |',
    '| CR-016 | İndirim | Onaylandı | 2026-12-13 | |',
  ]);
  commitAll(dir, 'iş');

  const r = json(sdlc(dir, 'set-status', '--status', 'Geliştirmede'));
  assert.deepEqual(r, { kind: 'cr', number: '016', status: 'Geliştirmede' });
  const index = read(dir, 'docs/analysis/INDEX.md');
  assert.match(index, /^\| CR-016 \| Rapor \| Onaylandı \| 2026-12-13 \| \|$/m);
  assert.match(index, /^\| CR-016 \| İndirim \| Geliştirmede \| \d{4}-\d{2}-\d{2} \| \|$/m);
});

test('set-status: INDEX satırı başlıkla seçilemiyorsa elle düzeltme ister, dosya ve INDEX değişmez', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  const docRel = 'docs/analysis/cr/CR-016-indirim.md';
  writeCrDoc(dir, docRel, 'CR-016 — Başka');
  writeIndex(dir, [
    '| CR-016 | Rapor | Onaylandı | 2026-12-13 | |',
    '| CR-016 | İndirim | Onaylandı | 2026-12-13 | |',
  ]);
  commitAll(dir, 'iş');
  const docBefore = read(dir, docRel);
  const indexBefore = read(dir, 'docs/analysis/INDEX.md');

  const r = sdlc(dir, 'set-status', '--status', 'Geliştirmede');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), "INDEX'te CR-016 satırı belirsiz; INDEX'i elle düzeltin.");
  assert.equal(read(dir, docRel), docBefore);
  assert.equal(read(dir, 'docs/analysis/INDEX.md'), indexBefore);
});

test('set-status: Taslak CR onaysız onaylanamaz; Taslak/Onaylandı hedefi reddedilir', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Atlatma'));
  const docRel = 'docs/analysis/cr/CR-001ma-atlatma.md';
  const before = read(dir, docRel);
  for (const s of ['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']) {
    const r = sdlc(dir, 'set-status', '--status', s);
    assert.equal(r.status, 1, s);
    assert.match(r.stderr, /Onay yalnız 'approve' ile verilir\./);
  }
  assert.equal(read(dir, docRel), before);
  json(sdlc(dir, 'approve'));
  const again = sdlc(dir, 'set-status', '--status', 'Onaylandı');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /Onay yalnız 'approve' ile verilir\./);
  assert.equal(sdlc(dir, 'set-status', '--status', 'Taslak').status, 1);
  assert.match(read(dir, docRel), /^Durum: Onaylandı$/m);
});

test('merge: aynı main\'den açılan iki CR sırayla birleşir, INDEX iki satırı da içerir', () => {
  const dir = project();
  const a = crReady(dir, 'Birinci');
  git(dir, 'checkout', 'main');
  const b = crReady(dir, 'Ikinci');
  json(sdlc(dir, 'lesson', '--context', 'b bağlamı', '--rule', 'b kuralı'));
  git(dir, 'commit', '-qam', 'ders b');
  json(sdlc(dir, 'merge'));
  git(dir, 'checkout', a.branch);
  json(sdlc(dir, 'lesson', '--context', 'a bağlamı', '--rule', 'a kuralı'));
  git(dir, 'commit', '-qam', 'ders a');
  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  const index = read(dir, 'docs/analysis/INDEX.md');
  assert.match(index, /\| CR-001ma \| Birinci \| Onaylandı \|/);
  assert.match(index, /\| CR-002ma \| Ikinci \| Onaylandı \|/);
  const lessons = read(dir, 'docs/sdlc/lessons.md');
  assert.ok(lessons.includes('a kuralı') && lessons.includes('b kuralı'));
  assert.ok(b);
});

function setMainTest(dir, cmd) {
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.testCommand = cmd;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));
}

test('merge: birleştirme sonrası testler main\'in testCommand\'ı ile çalışır', () => {
  const dir = project();
  setMainTest(dir, 'node -e "console.log(\'MAIN_TESTI\'); process.exit(1)"');
  git(dir, 'commit', '-qam', 'main testi kırık');
  json(sdlc(dir, 'new-cr', '--title', 'Testi Zayiflat'));
  json(sdlc(dir, 'approve'));
  setMainTest(dir, 'node -e ""');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'testi değiştir');
  const before = git(dir, 'rev-parse', 'main').trim();
  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /MAIN_TESTI/);
  assert.equal(git(dir, 'rev-parse', 'main').trim(), before);
});

test('merge: CR testCommand\'ı değiştirdiyse testCommandChanged bildirilir', () => {
  const dir = project();
  const plain = crReady(dir, 'Degismez');
  assert.equal(json(sdlc(dir, 'merge')).testCommandChanged, false);
  assert.ok(plain);
  json(sdlc(dir, 'new-cr', '--title', 'Degisir'));
  json(sdlc(dir, 'approve'));
  setMainTest(dir, 'node -e "process.exit(0)"');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'yeni test komutu');
  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  assert.equal(r.testCommandChanged, true);
});

// --- Review Focus 2: ana sürümde aynı kimlikli başka iş ---

function writeCrDoc(dir, rel, title, status = 'Onaylandı') {
  const file = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `# ${title}\n\nDurum: ${status}\n`);
}

function commitAll(dir, msg) {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', msg);
}

// Bağlantısız iki iş benzetimi: cr/016-b, ana sürüm CR-016-a'yı almadan önce ayrılır; dalda yalnız kendi dokümanı var.
function divergedPair(dir) {
  git(dir, 'checkout', '-q', '-b', 'cr/016-b');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-b.md', 'CR-016 — B İşi');
  commitAll(dir, 'dal işi');
  git(dir, 'checkout', '-q', 'main');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-a.md', 'CR-016 — A İşi');
  commitAll(dir, 'main işi');
  git(dir, 'checkout', '-q', 'cr/016-b');
}

test('merge: ana sürümde aynı numaralı başka iş varsa durur, dal ve main değişmez', () => {
  const dir = project();
  divergedPair(dir);
  const mainBefore = git(dir, 'rev-parse', 'main').trim();

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-b');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('merge: renumber sonrası eski numaralı işle birleşir', () => {
  const dir = project();
  divergedPair(dir);

  const renumbered = json(sdlc(dir, 'renumber'));
  assert.equal(renumbered.to, '016ma');
  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  assert.equal(r.number, '016ma');
  const files = git(dir, 'ls-tree', '--name-only', 'main:docs/analysis/cr').trim().split('\n');
  assert.ok(files.includes('CR-016-a.md'), 'eski iş ana sürümde kalır');
  assert.ok(files.includes('CR-016ma-b.md'), 'yeni kimlikli iş ana sürüme birleşir');
});

test('merge: çalışma ağacında main\'in aynı kimlikli dokümanı varken de çakışma yakalanır', () => {
  const dir = project();
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-a.md', 'CR-016 — A İşi');
  commitAll(dir, 'main işi');
  // Dal main'den sonra açıldı: çalışma ağacında A ve B dokümanları yan yana.
  git(dir, 'checkout', '-q', '-b', 'cr/016-b');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-b.md', 'CR-016 — B İşi');
  commitAll(dir, 'dal işi');

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-b');
});

test('merge: CR-016 ile CR-016ma aynı iş sayılmaz', () => {
  const dir = project();
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-a.md', 'CR-016 — A İşi');
  commitAll(dir, 'main işi');
  git(dir, 'checkout', '-q', '-b', 'cr/016ma-b');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016ma-b.md', 'CR-016ma — B İşi');
  commitAll(dir, 'dal işi');

  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  assert.equal(r.number, '016ma');
});

test('merge: main birleştirilmiş iki doküman varken çakışmayı onay denetiminden önce bildirir', () => {
  const dir = project();
  bothDocsScenario(dir, { aStatus: 'Canlıda (dev)', bStatus: 'Taslak' });
  const mainBefore = git(dir, 'rev-parse', 'main').trim();

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-b');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('merge: yerel main eskiyken uzak main\'deki aynı numara fetch sonrası yakalanır', () => {
  const dir = project();
  const bare = withOrigin(dir);
  git(dir, 'checkout', '-q', '-b', 'cr/016-b');
  writeCrDoc(dir, 'docs/analysis/cr/CR-016-b.md', 'CR-016 — B İşi');
  commitAll(dir, 'b işi');
  const mainBefore = git(dir, 'rev-parse', 'main').trim();

  // A başka bir klondan aynı numaralı işi ana sürüme gönderir; B'nin yerel main'i eski kalır.
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-a-'));
  const a = path.join(parent, 'a');
  git(parent, 'clone', '-q', bare, a);
  git(a, 'config', 'user.name', 'Tugrul');
  git(a, 'config', 'user.email', 'tugrul@example.com');
  writeCrDoc(a, 'docs/analysis/cr/CR-016-a.md', 'CR-016 — A İşi');
  addIndexRow(a, '016', 'A İşi', 'Onaylandı');
  commitAll(a, 'a işi');
  git(a, 'push', '-q', 'origin', 'main');

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-b');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('merge: aynı dosya adlı işte INDEX başlığı farklıysa çakışmayı bildirir', () => {
  const dir = project();
  const docRel = 'docs/analysis/cr/CR-016-indirim.md';
  const docFile = path.join(dir, ...docRel.split('/'));
  fs.writeFileSync(docFile, crDocText('CR-016', 'A İşi', 'Canlıda (dev)', ['AC-016-01']));
  addIndexRow(dir, '016', 'A İşi', 'Canlıda (dev)');
  commitAll(dir, 'main işi');
  const older = git(dir, 'rev-parse', 'HEAD~1').trim();
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim', older);
  fs.writeFileSync(docFile, crDocText('CR-016', 'B İşi', 'Onaylandı', ['AC-016-01']));
  addIndexRow(dir, '016', 'B İşi', 'Onaylandı');
  commitAll(dir, 'dal işi');
  const mainBefore = git(dir, 'rev-parse', 'main').trim();

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);
});

test('renumber: aynı dosya adlı bağlantısız iş birleşmiş sayılmaz, renumber sonrası birleşir', () => {
  const dir = project();
  const docRel = 'docs/analysis/cr/CR-016-indirim.md';
  const docFile = path.join(dir, ...docRel.split('/'));
  // B eski main'den ayrılır (main'i hiç birleştirmez): kendi CR-016-indirim.md dosyası, başlığı B İşi.
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  fs.writeFileSync(docFile, crDocText('CR-016', 'B İşi', 'Onaylandı', ['AC-016-01']));
  addIndexRow(dir, '016', 'B İşi', 'Onaylandı');
  commitAll(dir, 'b işi');
  const bRow = read(dir, 'docs/analysis/INDEX.md').split('\n').find((l) => l.startsWith('| CR-016 |'));
  // Ana sürümde aynı dosya adıyla A'nın işi.
  git(dir, 'checkout', '-q', 'main');
  fs.writeFileSync(docFile, crDocText('CR-016', 'A İşi', 'Canlıda (dev)', ['AC-016-01']));
  addIndexRow(dir, '016', 'A İşi', 'Canlıda (dev)');
  commitAll(dir, 'a işi');
  const aDoc = git(dir, 'show', `main:${docRel}`);
  const aRow = git(dir, 'show', 'main:docs/analysis/INDEX.md').split('\n').find((l) => l.startsWith('| CR-016 |'));
  const mainBefore = git(dir, 'rev-parse', 'main').trim();
  git(dir, 'checkout', '-q', 'cr/016-indirim');

  const refused = sdlc(dir, 'merge');
  assert.equal(refused.status, 1);
  assert.equal(refused.stderr.trim(), 'Ana sürümde aynı numaralı başka bir iş var (CR-016: A İşi). Önce bu işin numarasını değiştirin: sdlc renumber');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);

  // Aynı dosya adı "birleşmiş" sayılmaz: başlık farklı olduğundan renumber çalışır.
  const r = json(sdlc(dir, 'renumber'));
  assert.deepEqual(r, {
    from: '016',
    to: '016ma',
    branch: 'cr/016ma-indirim',
    oldBranch: 'cr/016-indirim',
    docPath: 'docs/analysis/cr/CR-016ma-indirim.md',
    changedFiles: ['docs/analysis/INDEX.md', 'docs/analysis/cr/CR-016-indirim.md', 'docs/analysis/cr/CR-016ma-indirim.md'],
    skippedAcIds: [],
    pushed: false,
  });
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016ma-indirim');
  // Aynı dosya adlı iş ana sürümde kalır: eski yol A'nın sürümüne geri alınır, B yeni dosyaya taşınır.
  assert.equal(read(dir, docRel), aDoc);
  assert.match(read(dir, 'docs/analysis/cr/CR-016ma-indirim.md'), /^# CR-016ma — B İşi$/m);
  const afterIndex = read(dir, 'docs/analysis/INDEX.md').split('\n');
  assert.ok(afterIndex.includes(bRow.replace('| CR-016 |', '| CR-016ma |')), 'B satırı yeni kimliğe geçmeli');

  const merged = json(sdlc(dir, 'merge'));
  assert.equal(merged.merged, true);
  assert.equal(merged.number, '016ma');
  // A'nın ana sürümdeki dokümanı ve INDEX satırı değişmez; B yanına eklenir.
  assert.equal(git(dir, 'show', `main:${docRel}`), aDoc);
  const mainIndex = git(dir, 'show', 'main:docs/analysis/INDEX.md').split('\n');
  assert.ok(mainIndex.includes(aRow), "A'nın INDEX satırı değişmemeli");
  assert.ok(mainIndex.some((l) => l.startsWith('| CR-016ma |') && l.includes('B İşi')), 'B satırı ana sürüme eklenmeli');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('renumber: git merge main sonrası aynı dosya adlı işte ana sürümün dokümanı silinmez', () => {
  const dir = project();
  const bare = withOrigin(dir);
  const docRel = 'docs/analysis/cr/CR-016-indirim.md';
  const indexRel = 'docs/analysis/INDEX.md';
  bSameNameBranch(dir);
  aPushesSameName(bare);
  // B yerel main'i güncelleyip main'i dala birleştirir; aynı dosya adında kendi sürümünü korur.
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'origin/main');
  git(dir, 'checkout', '-q', 'cr/016-indirim');
  const m = spawnSync('git', ['merge', '--no-edit', 'main'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(m.status, 0, 'aynı dosya adında çakışma beklenir');
  git(dir, 'checkout', '--ours', '--', docRel);
  const unmerged = git(dir, 'diff', '--name-only', '--diff-filter=U').trim().split('\n');
  if (unmerged.includes(indexRel)) {
    const ourRows = git(dir, 'show', `:2:${indexRel}`).split('\n').filter((l) => l.startsWith('| CR-016 |'));
    const lines = git(dir, 'show', `:3:${indexRel}`).split('\n');
    const at = lines.findIndex((l) => l.startsWith('| CR-016 |'));
    lines.splice(at + 1, 0, ...ourRows);
    fs.writeFileSync(path.join(dir, ...indexRel.split('/')), lines.join('\n'));
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'main birleştirildi');
  const aDoc = git(dir, 'show', `main:${docRel}`);

  const r = json(sdlc(dir, 'renumber'));
  assert.equal(r.to, '016ma');
  assert.equal(read(dir, docRel), aDoc);
  assert.match(read(dir, 'docs/analysis/cr/CR-016ma-indirim.md'), /^# CR-016ma — B İşi$/m);

  const merged = json(sdlc(dir, 'merge'));
  assert.equal(merged.merged, true);
  assert.equal(git(dir, 'show', `main:${docRel}`), aDoc);
  assert.match(git(dir, 'show', 'main:docs/analysis/cr/CR-016ma-indirim.md'), /^# CR-016ma — B İşi$/m);
  const mainIndex = git(dir, 'show', 'main:docs/analysis/INDEX.md').split('\n');
  assert.ok(mainIndex.some((l) => l.startsWith('| CR-016 |') && l.includes('A İşi')));
  assert.ok(mainIndex.some((l) => l.startsWith('| CR-016ma |') && l.includes('B İşi')));
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

// A (Tugrul) aynı dosya adıyla eski biçim işini uzak ana sürüme gönderir.
function aPushesSameName(bare, { title = 'A İşi' } = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-a-'));
  const a = path.join(parent, 'a');
  git(parent, 'clone', '-q', bare, a);
  git(a, 'config', 'user.name', 'Tugrul');
  git(a, 'config', 'user.email', 'tugrul@example.com');
  fs.writeFileSync(path.join(a, 'docs/analysis/cr/CR-016-indirim.md'), crDocText('CR-016', title, 'Onaylandı', ['AC-016-01']));
  writeFile(a, 'tests/a.test.js', '// AC-016-01\n');
  writeIndex(a, [`| CR-016 | ${title} | Onaylandı | 2026-12-13 | |`]);
  commitAll(a, 'a işi');
  git(a, 'push', '-q', 'origin', 'main');
  return a;
}

// B eski main'den ayrılır ve aynı dosya adıyla kendi işini açar.
function bSameNameBranch(dir, { title = 'B İşi' } = {}) {
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  fs.writeFileSync(path.join(dir, 'docs/analysis/cr/CR-016-indirim.md'), crDocText('CR-016', title, 'Onaylandı', ['AC-016-01', 'AC-016-02']));
  writeFile(dir, 'tests/b.test.js', '// AC-016-01\n// AC-016-02\n');
  writeIndex(dir, [`| CR-016 | ${title} | Onaylandı | 2026-12-13 | |`]);
  commitAll(dir, 'b işi');
}

// Yerel main eski kalır; origin/main fetch edilir.
function sameNameStaleMainSetup() {
  const dir = project();
  const bare = withOrigin(dir);
  bSameNameBranch(dir);
  aPushesSameName(bare);
  git(dir, 'fetch', '-q', 'origin');
  return dir;
}

function assertSameNameFinal(dir, aDoc) {
  const docRel = 'docs/analysis/cr/CR-016-indirim.md';
  assert.equal(git(dir, 'show', `main:${docRel}`), aDoc);
  assert.match(git(dir, 'show', 'main:docs/analysis/cr/CR-016ma-indirim.md'), /^# CR-016ma — B İşi$/m);
  const mainIndex = git(dir, 'show', 'main:docs/analysis/INDEX.md').split('\n');
  assert.ok(mainIndex.some((l) => l.startsWith('| CR-016 |') && l.includes('A İşi')), 'A INDEX satırı korunmalı');
  assert.ok(mainIndex.some((l) => l.startsWith('| CR-016ma |') && l.includes('B İşi')), 'B INDEX satırı yeni kimlikle eklenmeli');
  // A'nın testleri eski kimliği korur; B'nin testleri yeni kimliğe geçer.
  assert.equal(git(dir, 'show', 'main:tests/a.test.js'), '// AC-016-01\n');
  assert.equal(git(dir, 'show', 'main:tests/b.test.js'), '// AC-016ma-01\n// AC-016ma-02\n');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
}

function runSameNameStaleMain(dir, { mergeMainFirst }) {
  const aDoc = git(dir, 'show', 'origin/main:docs/analysis/cr/CR-016-indirim.md');
  const mainBefore = git(dir, 'rev-parse', 'main').trim();
  if (mergeMainFirst) git(dir, 'merge', '-q', '--no-edit', 'main');
  const r = json(sdlc(dir, 'renumber'));
  assert.equal(r.to, '016ma');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore, 'yerel main eski kalmalı');
  assert.equal(read(dir, 'docs/analysis/cr/CR-016-indirim.md'), aDoc);
  if (!mergeMainFirst) git(dir, 'merge', '-q', '--no-edit', 'main');
  const merged = json(sdlc(dir, 'merge'));
  assert.equal(merged.merged, true);
  assertSameNameFinal(dir, aDoc);
}

test('renumber+merge: yerel main eskiyken aynı dosya adlı işler renumber sonrası korunur', () => {
  runSameNameStaleMain(sameNameStaleMainSetup(), { mergeMainFirst: false });
});

test('renumber+merge: yerel main eskiyken git merge main sonrası da aynı dosya adlı işler korunur', () => {
  runSameNameStaleMain(sameNameStaleMainSetup(), { mergeMainFirst: true });
});

test('CLI kökü: SDLC projesi içindeki ayrı git deposunda SDLC hazır değil', () => {
  const dir = project();
  const nested = path.join(dir, 'vendor', 'lib');
  fs.mkdirSync(nested, { recursive: true });
  git(nested, 'init', '-q', '-b', 'main');
  const r = sdlc(nested, 'status');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sdlc init/);
  assert.equal(json(sdlc(path.join(dir, 'docs'), 'status')).project, 'deneme');
});
