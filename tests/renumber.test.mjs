import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git, bothDocsScenario } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';
import { upsertIndexRow } from '../lib/analysis.mjs';
import { replaceIndexRow } from '../lib/renumber.mjs';
import { INVALID_CODE_MSG, noCodeMsg } from '../lib/person.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });
const json = (r) => {
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const write = (dir, rel, text) => {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const commitAll = (dir, msg = 'x') => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', msg);
};

const OLD_DOC = 'docs/analysis/cr/CR-016-indirim.md';
const NEW_DOC = 'docs/analysis/cr/CR-016ma-indirim.md';
const RENUMBER_HINT = "Numara değiştirme yalnızca bir CR, BRD veya BF branch'inde yapılabilir.";
const BRANCH_HINT = "Bir CR, BRD veya BF branch'ine (cr/NNN-ad, brd/NNN-ad ya da bf/NNN-ad; kişi kodlu: cr/016ma-ad) geçin.";

// Baseline doldurulmuş, iş açılabilen proje; user.name sabit, kişi kodu varsayılan ma.
function project({ code = 'ma' } = {}) {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'user.name', 'Mustafa Atalar');
  if (code !== null) git(dir, 'config', 'sdlc.kod', code);
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  commitAll(dir, 'şablonlar');
  return dir;
}

// Eski biçimde bir iş dalı: cr/016-indirim, CR-016-indirim.md (iki AC) ve INDEX satırı; commit atar.
function oldStyleWork(dir) {
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  write(dir, OLD_DOC, [
    '# CR-016 — Sipariş İndirimi',
    '',
    'Durum: Onaylandı',
    '',
    '## 8. Kabul kriterleri',
    '',
    '- AC-016-01: Given bir, When iki, Then üç.',
    '- AC-016-02: Given iki, When üç, Then dört.',
    '',
  ].join('\n'));
  write(dir, 'docs/analysis/INDEX.md', upsertIndexRow(read(dir, 'docs/analysis/INDEX.md'), {
    nnn: '016', title: 'Sipariş İndirimi', status: 'Onaylandı', date: '2026-12-13',
  }));
  commitAll(dir, 'eski iş');
}

function withOrigin(dir) {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  return bare;
}

const INDEX_HEADER = [
  '# İş Analizleri Dizini',
  '',
  '| No | Başlık | Durum | Tarih | Etkilenen modüller |',
  '|---|---|---|---|---|',
];

function writeIndex(dir, rows) {
  write(dir, 'docs/analysis/INDEX.md', [...INDEX_HEADER, ...rows, ''].join('\n'));
}

function cloneOf(bare, name) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), `sdlc-${name}-`));
  const clone = path.join(parent, name);
  git(parent, 'clone', '-q', bare, clone);
  git(clone, 'config', 'user.name', name);
  git(clone, 'config', 'user.email', `${name}@example.com`);
  return clone;
}

test('renumber: doküman, başlık, AC kimlikleri, INDEX ve dal adı tek commit ile yenilenir', () => {
  const dir = project();
  oldStyleWork(dir);
  const testBody = [
    '// AC-016-01',
    '// AC-016-02',
    '// AC-0160-01',
    '// AC-016ma-01 önceden kişi kodlu',
    '// AC-116-01',
    '// XAC-016-01x',
    '',
  ].join('\n');
  write(dir, 'tests/a.test.js', testBody);
  commitAll(dir, 'testler');
  const beforeIndex = read(dir, 'docs/analysis/INDEX.md');
  const beforeRow = beforeIndex.split('\n').find((l) => l.startsWith('| CR-016 |'));
  assert.ok(beforeRow, 'başlangıç INDEX satırı bulunmalı');
  const rowIndex = beforeIndex.split('\n').indexOf(beforeRow);
  const commitsBefore = Number(git(dir, 'rev-list', '--count', 'HEAD').trim());

  const r = json(sdlc(dir, 'renumber'));
  assert.deepEqual(r, {
    from: '016',
    to: '016ma',
    branch: 'cr/016ma-indirim',
    oldBranch: 'cr/016-indirim',
    docPath: NEW_DOC,
    changedFiles: ['docs/analysis/INDEX.md', NEW_DOC, 'tests/a.test.js'],
    skippedAcIds: [],
    pushed: false,
  });
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016ma-indirim');
  assert.equal(fs.existsSync(path.join(dir, OLD_DOC)), false);
  assert.equal(read(dir, NEW_DOC), [
    '# CR-016ma — Sipariş İndirimi',
    '',
    'Durum: Onaylandı',
    'Açan: Mustafa Atalar (ma)',
    '',
    '## 8. Kabul kriterleri',
    '',
    '- AC-016ma-01: Given bir, When iki, Then üç.',
    '- AC-016ma-02: Given iki, When üç, Then dört.',
    '',
  ].join('\n'));
  // Review Focus 3: benzer kimlikler değişmez, yalnızca tam AC-016-NN eşleşir.
  assert.equal(read(dir, 'tests/a.test.js'), [
    '// AC-016ma-01',
    '// AC-016ma-02',
    '// AC-0160-01',
    '// AC-016ma-01 önceden kişi kodlu',
    '// AC-116-01',
    '// XAC-016-01x',
    '',
  ].join('\n'));
  const afterLines = read(dir, 'docs/analysis/INDEX.md').split('\n');
  assert.equal(afterLines[rowIndex], beforeRow.replace('| CR-016 |', '| CR-016ma |'));
  assert.equal(afterLines.some((l) => l.startsWith('| CR-016 |')), false);

  assert.equal(Number(git(dir, 'rev-list', '--count', 'HEAD').trim()), commitsBefore + 1);
  assert.equal(git(dir, 'log', '-1', '--format=%s').trim(), 'chore: CR-016 → CR-016ma (renumber)');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

// --- Birleştirme sonrası iki doküman: A ana sürümden, B iş dalından ---

test('renumber: main birleştirilmiş dalda kendi dokümanını ve testlerini yeniler', () => {
  const dir = project();
  bothDocsScenario(dir);
  const aDocBefore = read(dir, 'docs/analysis/cr/CR-016-a.md');
  const aTestBefore = read(dir, 'tests/a.test.js');
  const indexBefore = read(dir, 'docs/analysis/INDEX.md');
  const aRow = indexBefore.split('\n').find((l) => l.startsWith('| CR-016 |') && l.includes('A İşi'));
  const bRow = indexBefore.split('\n').find((l) => l.startsWith('| CR-016 |') && l.includes('B İşi'));
  assert.ok(aRow, 'A INDEX satırı bulunmalı');
  assert.ok(bRow, 'B INDEX satırı bulunmalı');
  const commitsBefore = Number(git(dir, 'rev-list', '--count', 'HEAD').trim());

  const r = json(sdlc(dir, 'renumber'));
  assert.deepEqual(r, {
    from: '016',
    to: '016ma',
    branch: 'cr/016ma-b',
    oldBranch: 'cr/016-b',
    docPath: 'docs/analysis/cr/CR-016ma-b.md',
    changedFiles: ['docs/analysis/INDEX.md', 'docs/analysis/cr/CR-016ma-b.md', 'tests/b.test.js'],
    skippedAcIds: [],
    pushed: false,
  });
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016ma-b');
  // A'nın ana sürümden gelen dokümanı ve testi değişmez.
  assert.equal(read(dir, 'docs/analysis/cr/CR-016-a.md'), aDocBefore);
  assert.equal(read(dir, 'tests/a.test.js'), aTestBefore);
  // B'nin testi ve dokümanı yeni kimliğe geçer.
  assert.equal(read(dir, 'tests/b.test.js'), '// AC-016ma-01\n// AC-016ma-02\n');
  const newDoc = read(dir, 'docs/analysis/cr/CR-016ma-b.md');
  assert.match(newDoc, /^# CR-016ma — B İşi$/m);
  assert.match(newDoc, /AC-016ma-01/);
  assert.match(newDoc, /AC-016ma-02/);
  const afterRows = read(dir, 'docs/analysis/INDEX.md').split('\n');
  assert.ok(afterRows.includes(aRow), 'A satırı aynı kalmalı');
  assert.ok(afterRows.includes(bRow.replace('| CR-016 |', '| CR-016ma |')), 'B satırı yeni kimliğe geçmeli');
  assert.equal(afterRows.filter((l) => l.startsWith('| CR-016 |')).length, 1);
  assert.equal(Number(git(dir, 'rev-list', '--count', 'HEAD').trim()), commitsBefore + 1);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('status: main birleştirilmiş iş dalı kendi dokümanını gösterir', () => {
  const dir = project();
  bothDocsScenario(dir, { bStatus: 'Geliştirmede' });

  const s = json(sdlc(dir, 'status'));
  assert.equal(s.branch, 'cr/016-b');
  assert.equal(s.cr.docPath, 'docs/analysis/cr/CR-016-b.md');
  assert.equal(s.cr.status, 'Geliştirmede');
});

test('renumber: INDEX satırı başlıkla belirlenemiyorsa elle düzeltme ister', () => {
  const dir = project();
  bothDocsScenario(dir);
  const indexRel = 'docs/analysis/INDEX.md';
  write(dir, indexRel, read(dir, indexRel).replace('| CR-016 | B İşi |', '| CR-016 | C İşi |'));
  commitAll(dir, 'INDEX başlığı karıştı');
  const headBefore = git(dir, 'rev-parse', 'HEAD').trim();

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), "INDEX'te CR-016 satırı belirsiz; INDEX'i elle düzeltin.");
  assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), headBefore);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-b');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
  assert.equal(fs.existsSync(path.join(dir, 'docs/analysis/cr/CR-016-b.md')), true);
});

test('renumber: hedef kimlik kullanılıyorsa sonraki numara + kod seçilir', () => {
  const dir = project();
  write(dir, 'docs/analysis/cr/CR-016ma-baska.md', '# CR-016ma — Başka İş\n\nDurum: Onaylandı\n');
  commitAll(dir, 'başka iş');
  oldStyleWork(dir);

  const r = json(sdlc(dir, 'renumber'));
  assert.equal(r.from, '016');
  assert.equal(r.to, '017ma');
  assert.equal(r.branch, 'cr/017ma-indirim');
  assert.equal(r.oldBranch, 'cr/016-indirim');
  assert.equal(r.docPath, 'docs/analysis/cr/CR-017ma-indirim.md');
  const doc = read(dir, r.docPath);
  assert.match(doc, /^# CR-017ma — Sipariş İndirimi$/m);
  assert.match(doc, /AC-017ma-01/);
  assert.match(doc, /AC-017ma-02/);
});

test('renumber --to: verilen kimlik parçası kullanılır', () => {
  const dir = project();
  oldStyleWork(dir);

  const r = json(sdlc(dir, 'renumber', '--to', '020ma'));
  assert.equal(r.to, '020ma');
  assert.equal(r.branch, 'cr/020ma-indirim');
  assert.equal(r.docPath, 'docs/analysis/cr/CR-020ma-indirim.md');
  assert.match(read(dir, r.docPath), /^# CR-020ma — Sipariş İndirimi$/m);
  assert.match(read(dir, r.docPath), /AC-020ma-01/);
});

test('renumber: Açan satırı yoksa yeni kimliğin koduyla Durum altına eklenir', () => {
  const dir = project();
  oldStyleWork(dir);

  json(sdlc(dir, 'renumber'));
  const doc = read(dir, NEW_DOC);
  assert.match(doc, /^Durum: Onaylandı\nAçan: Mustafa Atalar \(ma\)$/m);
  assert.equal((doc.match(/^Açan:/gm) || []).length, 1);
});

test('renumber: yeni kimlik kod taşımıyorsa Açan satırı eklenmez', () => {
  const dir = project();
  oldStyleWork(dir);

  json(sdlc(dir, 'renumber', '--to', '020'));
  const doc = read(dir, 'docs/analysis/cr/CR-020-indirim.md');
  assert.doesNotMatch(doc, /^Açan:/m);
});

test('renumber: var olan Açan satırı değiştirilmez', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  write(dir, OLD_DOC, [
    '# CR-016 — Sipariş İndirimi',
    '',
    'Durum: Onaylandı',
    'Açan: Eski Kişi (tu)',
    '',
  ].join('\n'));
  writeIndex(dir, ['| CR-016 | Sipariş İndirimi | Onaylandı | 2026-12-13 | |']);
  commitAll(dir, 'eski iş');

  json(sdlc(dir, 'renumber'));
  const doc = read(dir, NEW_DOC);
  assert.equal((doc.match(/^Açan:/gm) || []).length, 1);
  assert.match(doc, /^Açan: Eski Kişi \(tu\)$/m);
});

test('renumber: iş dalı değilken requireCr mesajıyla durur', () => {
  const dir = project();
  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), `${RENUMBER_HINT} Şu anki branch: main. ${BRANCH_HINT}`);
});

test('renumber: kirli ağaçta mevcut mesajla durur', () => {
  const dir = project();
  oldStyleWork(dir);
  write(dir, 'kirli.txt', 'x');
  const before = git(dir, 'rev-parse', 'HEAD').trim();

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'Çalışma dizininde kaydedilmemiş değişiklikler var. Önce bunları commit edin veya kaldırın.');
  assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), before);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
});

test('renumber: geçersiz --to birebir mesajla reddedilir', () => {
  const dir = project();
  oldStyleWork(dir);

  for (const bad of ['16ma', '016M', '016abcde']) {
    const r = sdlc(dir, 'renumber', '--to', bad);
    assert.equal(r.status, 1, bad);
    assert.equal(r.stderr.trim(), `--to geçersiz: ${bad} (ör. 016ma)`, bad);
  }
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
});

test('renumber: hedef kimlik kullanılıyorsa birebir mesajla durur', () => {
  const dir = project();
  oldStyleWork(dir);
  write(dir, 'docs/analysis/cr/CR-016ma-baska.md', '# CR-016ma — Başka İş\n\nDurum: Onaylandı\n');
  commitAll(dir, 'başka iş');
  const before = git(dir, 'rev-parse', 'HEAD').trim();

  const r = sdlc(dir, 'renumber', '--to', '016ma');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'CR-016ma zaten kullanılıyor.');
  assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), before);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
});

test('renumber: ana sürüme birleşmiş işin numarası değiştirilemez', () => {
  const dir = project();
  write(dir, OLD_DOC, '# CR-016 — İndirim\n\nDurum: Onaylandı\n');
  commitAll(dir, 'ana sürümde iş');
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  const before = git(dir, 'rev-parse', 'HEAD').trim();

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'Ana sürüme birleşmiş bir işin numarası değiştirilemez.');
  assert.equal(git(dir, 'rev-parse', 'HEAD').trim(), before);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('renumber: kod ayarlı değilken öneriyle birebir hata', () => {
  const dir = project({ code: null });
  oldStyleWork(dir);

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), noCodeMsg('ma'));
});

test('renumber: elle bozulmuş sdlc.kod değerini reddeder', () => {
  const dir = project({ code: 'M1' });
  oldStyleWork(dir);

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), INVALID_CODE_MSG);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
});

test('renumber: dal yeniden adlandırılır ve upstream bağı kaldırılır', () => {
  const dir = project();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');
  oldStyleWork(dir);
  git(dir, 'push', '-q', '-u', 'origin', 'cr/016-indirim');

  const r = json(sdlc(dir, 'renumber'));
  assert.equal(r.branch, 'cr/016ma-indirim');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016ma-indirim');
  const upstream = spawnSync('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(upstream.status, 0, 'upstream bağı kaldırılmalı');
  // Eski uzak dal silinmez (silme kararı kullanıcıya sorulur).
  assert.match(git(bare, 'branch').trim(), /cr\/016-indirim/);
});

test('renumber: ana sürümde de bulunan AC kimlikleri atlanır ve uyarı verilir', () => {
  const dir = project();
  // Taban test dosyası; main A satırını, iş dalı B satırını ekler. Aynı AC kimliği iki tarafta da var.
  write(dir, 'tests/a.test.js', '// base\n');
  commitAll(dir, 'taban test');
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  write(dir, OLD_DOC, [
    '# CR-016 — Sipariş İndirimi',
    '',
    'Durum: Onaylandı',
    '',
    '## 8. Kabul kriterleri',
    '',
    '- AC-016-01: Given bir, When iki, Then üç.',
    '- AC-016-02: Given iki, When üç, Then dört.',
    '',
  ].join('\n'));
  write(dir, 'docs/analysis/INDEX.md', upsertIndexRow(read(dir, 'docs/analysis/INDEX.md'), {
    nnn: '016', title: 'Sipariş İndirimi', status: 'Onaylandı', date: '2026-12-13',
  }));
  write(dir, 'tests/a.test.js', '// base\n// AC-016-01 B\n');
  commitAll(dir, 'iş dalı');
  git(dir, 'checkout', '-q', 'main');
  write(dir, 'tests/a.test.js', '// base\n// AC-016-01 A\n');
  commitAll(dir, 'ana sürüm testi');
  git(dir, 'checkout', '-q', 'cr/016-indirim');

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.skippedAcIds, [{ file: 'tests/a.test.js', ids: ['AC-016-01'] }]);
  assert.deepEqual(out.changedFiles, ['docs/analysis/INDEX.md', NEW_DOC]);
  assert.equal(
    r.stderr.trim(),
    'Uyarı: şu dosyalarda ana sürümde de bulunan kimlikler değiştirilmedi; elle kontrol edin: tests/a.test.js (AC-016-01)',
  );
  // Atlanan kimlik dosyada korunur; dosya değişmediği için commit'e girmez.
  assert.equal(read(dir, 'tests/a.test.js'), '// base\n// AC-016-01 B\n');
  assert.match(read(dir, NEW_DOC), /^# CR-016ma — Sipariş İndirimi$/m);
  assert.match(read(dir, NEW_DOC), /AC-016ma-01/);
  assert.match(read(dir, NEW_DOC), /AC-016ma-02/);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('renumber: birleşmiş denetimi origin/main kullanır (yerel main eski)', () => {
  const dir = project();
  const bare = withOrigin(dir);
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  write(dir, OLD_DOC, '# CR-016 — Aynı İş\n\nDurum: Onaylandı\n');
  writeIndex(dir, ['| CR-016 | Aynı İş | Onaylandı | 2026-12-13 | |']);
  commitAll(dir, 'b işi');
  // A aynı dosyayı aynı başlıkla ana sürüme gönderir; yerel main eski kalır.
  const a = cloneOf(bare, 'a');
  write(a, OLD_DOC, '# CR-016 — Aynı İş\n\nDurum: Onaylandı\n\nA sürümü.\n');
  writeIndex(a, ['| CR-016 | Aynı İş | Onaylandı | 2026-12-13 | |']);
  commitAll(a, 'a işi');
  git(a, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  const mainBefore = git(dir, 'rev-parse', 'main').trim();

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trim(), 'Ana sürüme birleşmiş bir işin numarası değiştirilemez.');
  assert.equal(git(dir, 'rev-parse', 'main').trim(), mainBefore);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'cr/016-indirim');
});

test('renumber: AC atlama karşılaştırması origin/main kullanır (yerel main eski)', () => {
  const dir = project();
  const bare = withOrigin(dir);
  git(dir, 'checkout', '-q', '-b', 'cr/016-indirim');
  write(dir, 'docs/analysis/cr/CR-016-b.md', '# CR-016 — B İşi\n\nDurum: Onaylandı\n\n- AC-016-01\n- AC-016-02\n');
  write(dir, 'tests/a.test.js', '// AC-016-01 B\n// AC-016-02 B\n');
  writeIndex(dir, ['| CR-016 | B İşi | Onaylandı | 2026-12-13 | |']);
  commitAll(dir, 'b işi');
  // A aynı test dosyasına kendi AC-016-01'ini ekleyip ana sürüme gönderir.
  const a = cloneOf(bare, 'a');
  write(a, 'docs/analysis/cr/CR-016-a.md', '# CR-016 — A İşi\n\nDurum: Onaylandı\n\n- AC-016-01\n');
  write(a, 'tests/a.test.js', '// AC-016-01 A\n');
  writeIndex(a, ['| CR-016 | A İşi | Onaylandı | 2026-12-13 | |']);
  commitAll(a, 'a işi');
  git(a, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');

  const r = sdlc(dir, 'renumber');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.skippedAcIds, [{ file: 'tests/a.test.js', ids: ['AC-016-01'] }]);
  assert.equal(read(dir, 'tests/a.test.js'), '// AC-016-01 B\n// AC-016ma-02 B\n');
  assert.equal(
    r.stderr.trim(),
    'Uyarı: şu dosyalarda ana sürümde de bulunan kimlikler değiştirilmedi; elle kontrol edin: tests/a.test.js (AC-016-01)',
  );
  assert.match(read(dir, 'docs/analysis/cr/CR-016ma-b.md'), /^# CR-016ma — B İşi$/m);
});

test('replaceIndexRow: birden çok satır ve eşleşen başlık yoksa hata verir', () => {
  const index = [
    '# İş Analizleri Dizini',
    '',
    '| No | Başlık | Durum | Tarih | Etkilenen modüller |',
    '|---|---|---|---|---|',
    '| CR-016 | A İşi | Onaylandı | 2026-12-13 |  |',
    '| CR-016 | C İşi | Onaylandı | 2026-12-13 |  |',
    '',
  ].join('\n');

  assert.throws(
    () => replaceIndexRow(index, 'CR', '016', '016ma', 'B İşi'),
    { message: "INDEX'te CR-016 satırı belirsiz; INDEX'i elle düzeltin." },
  );
});
