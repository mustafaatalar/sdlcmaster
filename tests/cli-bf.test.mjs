import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';
import {
  BF_GUIDANCE, BF_ONLY_MSG, bfAlreadyStartedMsg, bfUnfilledMsg, bfNeedsApprovalMsg, bfMergeNeedsApprovalMsg,
  bfInvalidApprovalLineMsg, bfNoApprovalNeededMsg, bfMergeNotStartedMsg, bfDocMissingMsg,
} from '../lib/bugfix.mjs';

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
const commitAll = (dir, message = 'değişiklik') => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', message);
};

// Baseline hâlâ şablon: projede henüz iş analizi yok, new-bf yine de açılabilir.
function project() {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  commitAll(dir, 'şablonlar');
  return dir;
}

// Baseline doldurulmuş proje: new-cr/new-brd açılabilir.
function analyzedProject() {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  commitAll(dir, 'şablonlar');
  return dir;
}

const S4 = '## 4. Kök neden';
const S5 = '## 5. Çözüm';
const S6 = '## 6. Ekrana ve kullanım sürecine etkisi';

const fill = (md, heading, text) => md.replace(BF_GUIDANCE[heading], () => text);

// 4, 5 ve 6. bölümleri doldurur; approval verilirse Kullanıcı onayı satırını da değiştirir.
function fillBf(dir, docRel, { approval = null } = {}) {
  let md = fill(fill(fill(read(dir, docRel), S4, 'Toplam yanlış hesaplanıyor.'), S5, 'Toplam düzeltilecek.'), S6, 'Ekran aynı kalıyor.');
  if (approval) md = md.replace(/^Kullanıcı onayı:.*$/m, () => `Kullanıcı onayı: ${approval}`);
  write(dir, docRel, md);
}

function setApproval(dir, docRel, value) {
  write(dir, docRel, read(dir, docRel).replace(/^Kullanıcı onayı:.*$/m, () => `Kullanıcı onayı: ${value}`));
}

test('new-bf: analizi olmayan projede açılır; doküman ve INDEX satırı Taslak', () => {
  const dir = project();
  const noTitle = sdlc(dir, 'new-bf');
  assert.equal(noTitle.status, 1);
  assert.match(noTitle.stderr, /sdlc new-bf --title "Sipariş toplamı yanlış hesaplanıyor"/);

  const r = json(sdlc(dir, 'new-bf', '--title', 'Sipariş Toplamı'));
  assert.deepEqual(r, {
    kind: 'bf',
    number: '001ma',
    branch: 'bf/001ma-siparis-toplami',
    docPath: 'docs/analysis/bf/BF-001ma-siparis-toplami.md',
  });
  assert.equal(git(dir, 'branch', '--show-current').trim(), r.branch);
  const doc = read(dir, r.docPath);
  assert.match(doc, /^# BF-001ma — Sipariş Toplamı$/m);
  assert.match(doc, /^Durum: Taslak$/m);
  assert.match(doc, /^Kullanıcı onayı: Gerekmiyor$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BF-001ma \| Sipariş Toplamı \| Taslak \| \d{4}-\d{2}-\d{2} \|/);
});

test('new-bf: CR-001ma varken 002ma numarasını ve BF-002ma INDEX satırını alır', () => {
  const dir = analyzedProject();
  json(sdlc(dir, 'new-cr', '--title', 'İlk İş'));
  commitAll(dir, 'cr 1');
  git(dir, 'checkout', 'main');

  const r = json(sdlc(dir, 'new-bf', '--title', 'İkinci Hata'));
  assert.equal(r.number, '002ma');
  assert.equal(r.branch, 'bf/002ma-ikinci-hata');
  assert.equal(r.docPath, 'docs/analysis/bf/BF-002ma-ikinci-hata.md');
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BF-002ma \| İkinci Hata \| Taslak \|/);
});

test('new-bf: projede BF şablonu yoksa eklentinin şablonunu kullanır', () => {
  const dir = project();
  fs.rmSync(path.join(dir, 'docs', 'analysis', 'bf', '_SABLON.md'));
  commitAll(dir, 'bf şablonu silindi');

  const r = json(sdlc(dir, 'new-bf', '--title', 'Şablonsuz'));
  const doc = read(dir, r.docPath);
  assert.match(doc, /^Kullanıcı onayı: Gerekmiyor$/m);
  assert.match(doc, /^## 4\. Kök neden$/m);
});

test('bf-start: BF dalı değilse BF_ONLY_MSG', () => {
  const dir = analyzedProject();
  let r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), BF_ONLY_MSG);

  json(sdlc(dir, 'new-cr', '--title', 'CR Dalı'));
  r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), BF_ONLY_MSG);
});

test('bf-start: BF dalında doküman yoksa bfDocMissingMsg', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'bf/001-belgesiz');

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfDocMissingMsg('001'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'bf/001-belgesiz');
});

test('bf-start: Kullanıcı onayı satırı eksikse bfInvalidApprovalLineMsg', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Onaysız Satır'));
  fillBf(dir, bf.docPath);
  write(dir, bf.docPath, read(dir, bf.docPath).replace(/^Kullanıcı onayı:.*\n/m, ''));

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfInvalidApprovalLineMsg('001ma'));
});

test('bf-start: ek açıklamalı onay değeri geçersiz sayılır', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Ek Açıklama'));
  fillBf(dir, bf.docPath);
  write(dir, bf.docPath, read(dir, bf.docPath)
    .replace(/^Kullanıcı onayı:.*$/m, () => 'Kullanıcı onayı: Gerekiyor (ekran değişiyor)'));

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfInvalidApprovalLineMsg('001ma'));
});

test('bf-start: kalın yazılmış **Kullanıcı onayı:** satırı geçersiz sayılır', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Kalın Satır'));
  fillBf(dir, bf.docPath);
  write(dir, bf.docPath, read(dir, bf.docPath)
    .replace(/^Kullanıcı onayı:.*$/m, () => '**Kullanıcı onayı:** Gerekmiyor'));

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfInvalidApprovalLineMsg('001ma'));
});

test('bf-start: şablon halindeki dokümanda bfUnfilledMsg; doküman değişmez', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Boş Doküman'));
  const before = read(dir, bf.docPath);

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfUnfilledMsg('001ma'));
  assert.equal(read(dir, bf.docPath), before);
});

test("bf-start: 4 ve 5 dolu, 6'da yönlendirme cümlesi kalmışsa bfUnfilledMsg", () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Etki Eksik'));
  let md = fill(fill(read(dir, bf.docPath), S4, 'Kök neden.'), S5, 'Çözüm.');
  write(dir, bf.docPath, md);

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfUnfilledMsg('001ma'));
});

test('bf-start: Kullanıcı onayı Gerekiyor ise bfNeedsApprovalMsg', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Onay Gerekli'));
  fillBf(dir, bf.docPath, { approval: 'Gerekiyor' });

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfNeedsApprovalMsg('001ma'));
});

test('bf-start: dolu ve Gerekmiyor dokümanı başlatır; ikinci çalıştırma bfAlreadyStartedMsg', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Başlat'));
  fillBf(dir, bf.docPath);

  const r = json(sdlc(dir, 'bf-start'));
  assert.equal(r.kind, 'bf');
  assert.equal(r.number, '001ma');
  assert.equal(r.status, 'Geliştirmede');
  assert.equal(r.startedBy, 'Test Kullanici');
  assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);

  const doc = read(dir, bf.docPath);
  assert.match(doc, /^Durum: Geliştirmede$/m);
  assert.match(doc, /^Başlatan: Test Kullanici$/m);
  assert.match(doc, /^Tarih: \d{4}-\d{2}-\d{2}$/m);
  assert.doesNotMatch(doc, /^Onaylayan:/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BF-001ma \| Başlat \| Geliştirmede \|/);

  const again = sdlc(dir, 'bf-start');
  assert.equal(again.status, 1);
  assert.equal(again.stderr.trim(), bfAlreadyStartedMsg('001ma', 'Geliştirmede'));
});

test('bf-start: git user.name yoksa approve mesajıyla hata, doküman değişmez', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Kullanıcı Adı'));
  fillBf(dir, bf.docPath);
  const before = read(dir, bf.docPath);
  git(dir, 'config', 'user.name', '');

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'git user.name ayarlı değil. Önce: git config user.name "Adınız"');
  assert.equal(read(dir, bf.docPath), before);
});

test('bf-start: "Durum:" satırı yoksa normal Türkçe hata', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Durumsuz'));
  fillBf(dir, bf.docPath);
  write(dir, bf.docPath, read(dir, bf.docPath).replace(/^Durum:.*\n/m, ''));

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), 'Dokümanda "Durum:" satırı bulunamadı.');
  assert.doesNotMatch(r.stderr, /Beklenmeyen hata/);
});

test('bf-start: Gerekiyor commit edilip Gerekmiyor yapılsa da bfNeedsApprovalMsg (tek yönlü kilit)', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Geri Çevirme'));
  fillBf(dir, bf.docPath, { approval: 'Gerekiyor' });
  commitAll(dir, 'gerekiyor');
  setApproval(dir, bf.docPath, 'Gerekmiyor');
  commitAll(dir, 'gerekmiyor');

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfNeedsApprovalMsg('001ma'));
});

test('bf-start: geçmişte ek açıklamalı Gerekiyor yazdıysa kilit açılır', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Ek Açıklamalı Kilit'));
  fillBf(dir, bf.docPath, { approval: 'Gerekiyor (ekran değişiyor)' });
  commitAll(dir, 'gerekiyor');
  setApproval(dir, bf.docPath, 'Gerekmiyor');
  commitAll(dir, 'gerekmiyor');

  const r = sdlc(dir, 'bf-start');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfNeedsApprovalMsg('001ma'));
});

test('merge: bf-start sonrası Gerekiyor yapılıp Gerekmiyor\'a çevrilse de bfMergeNeedsApprovalMsg; dal değişmez', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Merge Kilidi'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  commitAll(dir, 'başlat');
  setApproval(dir, bf.docPath, 'Gerekiyor');
  commitAll(dir, 'gerekiyor');
  setApproval(dir, bf.docPath, 'Gerekmiyor');
  commitAll(dir, 'gerekmiyor');

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfMergeNeedsApprovalMsg('001ma'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), bf.branch);
});

test('approve: Taslak Gerekiyor BF Onaylandı olur; set-status Geliştirmede çalışır', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Onay'));
  fillBf(dir, bf.docPath, { approval: 'Gerekiyor' });

  const r = json(sdlc(dir, 'approve'));
  assert.equal(r.kind, 'bf');
  assert.equal(r.number, '001ma');
  assert.equal(r.status, 'Onaylandı');
  assert.equal(r.approver, 'Test Kullanici');
  assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
  const doc = read(dir, bf.docPath);
  assert.match(doc, /^Durum: Onaylandı$/m);
  assert.match(doc, /^Onaylayan: Test Kullanici$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BF-001ma \| Onay \| Onaylandı \|/);

  assert.deepEqual(json(sdlc(dir, 'set-status', '--status', 'Geliştirmede')), { kind: 'bf', number: '001ma', status: 'Geliştirmede' });
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BF-001ma \| Onay \| Geliştirmede \|/);
});

test('approve: Taslak Gerekmiyor BF reddedilir, Onaylayan yazılmaz', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Onay Gerekmez'));
  fillBf(dir, bf.docPath);
  const before = read(dir, bf.docPath);

  const r = sdlc(dir, 'approve');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfNoApprovalNeededMsg('001ma'));
  assert.equal(read(dir, bf.docPath), before);
});

test('approve: bf-start sonrası Gerekiyor olan BF durumu değişmez, Onaylayan yazılır; kod serbest', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Kapsam Büyüdü'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  setApproval(dir, bf.docPath, 'Gerekiyor');
  commitAll(dir, 'kapsam büyüdü');

  const r = json(sdlc(dir, 'approve'));
  assert.equal(r.kind, 'bf');
  assert.equal(r.number, '001ma');
  assert.equal(r.status, 'Geliştirmede');
  assert.equal(r.approver, 'Test Kullanici');
  const doc = read(dir, bf.docPath);
  assert.match(doc, /^Durum: Geliştirmede$/m);
  assert.match(doc, /^Onaylayan: Test Kullanici$/m);
  assert.match(doc, /^Başlatan: Test Kullanici$/m);

  const status = json(sdlc(dir, 'status'));
  assert.equal(status.cr.userApproval, 'onaylandı');
});

test('approve: gövdedeki Onaylayan onay sayılmaz; başlıktaki Başlatan ile kapsam onayı yazılır', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Gövde Onaylayan'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  setApproval(dir, bf.docPath, 'Gerekiyor');
  write(dir, bf.docPath, `${read(dir, bf.docPath)}\n## 1. Belirti\nOnaylayan: Gövde\n`);

  const r = json(sdlc(dir, 'approve'));
  assert.equal(r.status, 'Geliştirmede');
  assert.equal(r.approver, 'Test Kullanici');
  const doc = read(dir, bf.docPath);
  assert.match(doc, /^Onaylayan: Test Kullanici$/m);
  assert.equal((doc.match(/^Onaylayan:/gm) || []).length, 2);
});

test('merge: kullanıcı onayı bekleyen Gerekiyor BF reddedilir', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Onaysız Merge'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  setApproval(dir, bf.docPath, 'Gerekiyor');
  commitAll(dir, 'gerekiyor');

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfMergeNeedsApprovalMsg('001ma'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), bf.branch);
});

test('merge: tanınmayan onay değeri (ek açıklamalı) birleştirmeyi engeller', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Ek Açıklamalı Merge'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  setApproval(dir, bf.docPath, 'Gerekiyor (ekran değişiyor)');
  commitAll(dir, 'gerekiyor (ekran)');

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfMergeNeedsApprovalMsg('001ma'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), bf.branch);
});

test('merge: Taslak BF henüz başlatılmadı mesajıyla reddedilir', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Taslak Merge'));
  fillBf(dir, bf.docPath);

  const r = sdlc(dir, 'merge');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), bfMergeNotStartedMsg('001ma'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), bf.branch);
});

test('merge: Gerekmiyor BF testler geçince main\'e birleşir', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Birleşen'));
  fillBf(dir, bf.docPath);
  json(sdlc(dir, 'bf-start'));
  commitAll(dir, 'bf');

  const r = json(sdlc(dir, 'merge'));
  assert.equal(r.merged, true);
  assert.equal(r.pushed, false);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
  assert.equal(git(dir, 'rev-parse', '--short', 'HEAD').trim(), r.commit);
  assert.equal(git(dir, 'rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').length, 3);
  assert.ok(git(dir, 'branch', '--merged', 'main').includes(bf.branch));
});

test('status: BF userApproval gerekmedi, bekliyor ve onaylandı', () => {
  const dir = project();
  json(sdlc(dir, 'new-bf', '--title', 'Durum'));
  assert.equal(json(sdlc(dir, 'status')).cr.userApproval, 'gerekmedi');

  setApproval(dir, 'docs/analysis/bf/BF-001ma-durum.md', 'Gerekiyor');
  assert.equal(json(sdlc(dir, 'status')).cr.userApproval, 'bekliyor');

  json(sdlc(dir, 'approve'));
  assert.equal(json(sdlc(dir, 'status')).cr.userApproval, 'onaylandı');
});

test('status: Gerekiyor commit edilip Gerekmiyor yapılsa da bekliyor (tek yönlü kilit)', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Durum Kilidi'));
  setApproval(dir, bf.docPath, 'Gerekiyor');
  commitAll(dir, 'gerekiyor');
  setApproval(dir, bf.docPath, 'Gerekmiyor');
  commitAll(dir, 'gerekmiyor');

  assert.equal(json(sdlc(dir, 'status')).cr.userApproval, 'bekliyor');
});

test('ac-check: BF dalında çalışır ve kind bf döner', () => {
  const dir = project();
  const bf = json(sdlc(dir, 'new-bf', '--title', 'Kabul'));
  write(dir, bf.docPath, `${read(dir, bf.docPath)}\n- AC-001ma-01: Hata artık oluşmuyor.\n`);
  write(dir, 'tests/kabul.test.mjs', "import { test } from 'node:test';\ntest('AC-001ma-01', () => {});\n");

  const r = json(sdlc(dir, 'ac-check'));
  assert.deepEqual(r, { kind: 'bf', required: ['AC-001ma-01'], missing: [] });
});

test('mesajlar: requireCr eki ve komut ipuçları BF\'i anar', () => {
  const dir = analyzedProject();
  const suffix = /Bir CR, BRD veya BF branch'ine \(cr\/NNN-ad, brd\/NNN-ad ya da bf\/NNN-ad; kişi kodlu: cr\/016ma-ad\) geçin\./;

  for (const [args, hint] of [
    [['approve'], /Onay yalnızca bir CR, BRD veya BF branch'inde verilebilir\./],
    [['set-status', '--status', 'Geliştirmede'], /Durum yalnızca bir CR, BRD veya BF branch'inde değiştirilebilir\./],
    [['merge'], /Birleştirme yalnızca bir CR, BRD veya BF branch'inden yapılabilir\./],
    [['ac-check'], /Kabul kriterleri yalnızca bir CR, BRD veya BF branch'inde kontrol edilebilir\./],
  ]) {
    const r = sdlc(dir, ...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, hint);
    assert.match(r.stderr, suffix);
  }
});

test('upgrade: bf/ dalında çalışır; main\'de yeni dal kuralıyla reddedilir', () => {
  const dir = project();
  json(sdlc(dir, 'new-bf', '--title', 'Yükseltme'));
  const r = json(sdlc(dir, 'init', '--upgrade'));
  assert.ok(Array.isArray(r.updated));
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'bf/001ma-yukseltme');

  git(dir, 'checkout', 'main');
  const main = sdlc(dir, 'init', '--upgrade');
  assert.equal(main.status, 1);
  assert.equal(
    main.stderr.trim(),
    `Yükseltme yalnız cr/, brd/ veya bf/ branch'inde yapılır (şu an: main). Önce bir CR, BRD veya BF branch'ine geçin.`,
  );
});
