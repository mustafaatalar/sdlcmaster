import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';
import {
  BF_GUIDANCE, readUserApproval, userApprovalState, unfilledSections, markStarted, addApprover, everRequired,
  hasApprover, hasStarter,
  BF_ONLY_MSG, bfAlreadyStartedMsg, bfNeedsApprovalMsg, bfUnfilledMsg, bfMergeNeedsApprovalMsg,
  bfEditNeedsApprovalMsg, bfNotStartedMsg, bfInvalidApprovalLineMsg, bfNoApprovalNeededMsg, bfMergeNotStartedMsg,
  bfDocMissingMsg,
} from '../lib/bugfix.mjs';

const TEMPLATE = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project', 'docs', 'analysis', 'bf', '_SABLON.md'),
  'utf8',
);

const S4 = '## 4. Kök neden';
const S5 = '## 5. Çözüm';
const S6 = '## 6. Ekrana ve kullanım sürecine etkisi';

// Bölümün şablon yönlendirme cümlesini verilen metinle değiştirir.
function fill(md, heading, text) {
  return md.replace(BF_GUIDANCE[heading], text);
}

test('readUserApproval: Gerekmiyor/Gerekiyor okunur; CRLF ve geçersiz değer', () => {
  assert.equal(readUserApproval('Kullanıcı onayı: Gerekmiyor\n'), 'Gerekmiyor');
  assert.equal(readUserApproval('Kullanıcı onayı: Gerekiyor\r\n'), 'Gerekiyor');
  assert.equal(readUserApproval('# BF\n\nDurum: Taslak\n'), null);
  assert.equal(readUserApproval('Kullanıcı onayı: \n'), null);
  assert.equal(readUserApproval('Kullanıcı onayı: Belki\n'), null);
});

test('userApprovalState: gerekmedi, bekliyor, onaylandı ve null; CRLF', () => {
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekmiyor\n'), 'gerekmedi');
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor\n'), 'bekliyor');
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor\nOnaylayan: Ali\n'), 'onaylandı');
  assert.equal(userApprovalState(null), null);
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor\r\nOnaylayan: Ali\r\n'), 'onaylandı');
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor\r\nTarih: 2026-12-09\r\n'), 'bekliyor');
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekmiyor\r\nOnaylayan: Ali\r\n'), 'gerekmedi');
});

test('userApprovalState: eksik veya tanınmayan değer Gerekiyor sayılır (kapalı kapı)', () => {
  assert.equal(userApprovalState('# BF\n'), 'bekliyor');
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor (ekran değişiyor)\n'), 'bekliyor');
  assert.equal(userApprovalState('**Kullanıcı onayı:** Gerekmiyor\n'), 'bekliyor');
  assert.equal(userApprovalState('Kullanıcı onayı: Belki\nOnaylayan: Ali\n'), 'onaylandı');
});

test('hasApprover/hasStarter: yalnız başlık bloğu; gövdedeki satırlar sayılmaz', () => {
  assert.equal(hasApprover('Kullanıcı onayı: Gerekiyor\nOnaylayan: Ali\n'), true);
  assert.equal(hasApprover('Kullanıcı onayı: Gerekiyor\nOnaylayan:   \n'), false);
  assert.equal(hasApprover('Kullanıcı onayı: Gerekiyor\n\n## 1. Belirti\nOnaylayan: Ali\n'), false);
  assert.equal(hasStarter('Durum: Taslak\nBaşlatan: Ali\n'), true);
  assert.equal(hasStarter('Durum: Taslak\n\n## 1. Belirti\nBaşlatan: Ali\n'), false);
  assert.equal(userApprovalState('Kullanıcı onayı: Gerekiyor\n\n## 1. Belirti\nOnaylayan: Ali\n'), 'bekliyor');
});

test('unfilledSections: şablonda 4, 5 ve 6 doldurulmamış', () => {
  assert.deepEqual(unfilledSections(TEMPLATE), [S4, S5, S6]);
});

test('unfilledSections: 4 ve 5 doldurulunca yalnız 6 kalır; CRLF', () => {
  const md = fill(fill(TEMPLATE, S4, 'Toplam yanlış hesaplanıyor.'), S5, 'Toplam fonksiyonu düzeltilecek.');
  assert.deepEqual(unfilledSections(md), [S6]);
  assert.deepEqual(unfilledSections(md.replace(/\n/g, '\r\n')), [S6]);
});

test('unfilledSections: hepsi doluysa boş; boşluktan ibaret gövde doldurulmamış sayılır', () => {
  const all = fill(fill(fill(TEMPLATE, S4, 'Kök neden.'), S5, 'Çözüm.'), S6, 'Ekran aynı kalıyor.');
  assert.deepEqual(unfilledSections(all), []);
  const blank = fill(fill(TEMPLATE, S4, 'Kök neden.'), S5, 'Çözüm.').replace(BF_GUIDANCE[S6], '   ');
  assert.deepEqual(unfilledSections(blank), [S6]);
});

test('markStarted: Durum Geliştirmede, Başlatan ve Tarih sırası; Onaylayan yazılmaz', () => {
  const out = markStarted(TEMPLATE, 'Ali Veli', '2026-12-09');
  const lines = out.split('\n');
  const i = lines.indexOf('Durum: Geliştirmede');
  assert.ok(i >= 0, 'Durum: Geliştirmede satırı yok');
  assert.equal(lines[i + 1], 'Başlatan: Ali Veli');
  assert.equal(lines[i + 2], 'Tarih: 2026-12-09');
  assert.doesNotMatch(out, /^Onaylayan:/m);
  assert.equal(readUserApproval(out), 'Gerekmiyor');

  const again = markStarted(out, 'Veli', '2026-12-10');
  assert.equal((again.match(/^Başlatan:/gm) || []).length, 1);
  assert.equal((again.match(/^Tarih:/gm) || []).length, 1);
  assert.match(again, /^Başlatan: Veli\nTarih: 2026-12-10$/m);
});

test('markStarted: CRLF belgede satır sonları korunur', () => {
  const out = markStarted(TEMPLATE.replace(/\n/g, '\r\n'), 'Ali', '2026-12-09');
  assert.match(out, /^Durum: Geliştirmede\r\nBaşlatan: Ali\r\nTarih: 2026-12-09\r\n/m);
});

test('addApprover: Durum/Başlatan/Onaylayan/Tarih sırası, Durum değişmez', () => {
  const started = markStarted(TEMPLATE, 'Ali', '2026-12-09');
  const out = addApprover(started, 'Veli', '2026-12-10');
  const lines = out.split('\n');
  const i = lines.indexOf('Durum: Geliştirmede');
  assert.equal(lines[i + 1], 'Başlatan: Ali');
  assert.equal(lines[i + 2], 'Onaylayan: Veli');
  assert.equal(lines[i + 3], 'Tarih: 2026-12-10');
  assert.equal((out.match(/^Onaylayan:/gm) || []).length, 1);
  assert.equal((out.match(/^Tarih:/gm) || []).length, 1);
  assert.match(out, /^Durum: Geliştirmede$/m);
});

test('addApprover: Başlatan yoksa Onaylayan Durum satırının altına eklenir', () => {
  const out = addApprover(TEMPLATE, 'Veli', '2026-12-10');
  const lines = out.split('\n');
  const i = lines.indexOf('Durum: Taslak');
  assert.equal(lines[i + 1], 'Onaylayan: Veli');
  assert.equal(lines[i + 2], 'Tarih: 2026-12-10');
});

function writeBfDoc(root, rel, approval, { crlf = false } = {}) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const text = `# BF-012\n\nDurum: Taslak\nKullanıcı onayı: ${approval}\n`;
  fs.writeFileSync(p, crlf ? text.replace(/\n/g, '\r\n') : text);
}

test('everRequired: geçmişte Gerekiyor yazdıysa true, hiç yazmadıysa false', () => {
  const root = makeTempRepo();
  const rel = 'docs/analysis/bf/BF-012-x.md';
  git(root, 'checkout', '-q', '-b', 'bf/012-x');
  writeBfDoc(root, rel, 'Gerekiyor', { crlf: true });
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekiyor');
  writeBfDoc(root, rel, 'Gerekmiyor');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekmiyor');
  assert.equal(everRequired(root, 'bf/012-x', rel), true);

  const other = makeTempRepo();
  git(other, 'checkout', '-q', '-b', 'bf/012-x');
  writeBfDoc(other, rel, 'Gerekmiyor');
  git(other, 'add', '-A');
  git(other, 'commit', '-qm', 'gerekmiyor');
  assert.equal(everRequired(other, 'bf/012-x', rel), false);
});

test('everRequired: git hatasında fırlatmaz, false döner', () => {
  const root = makeTempRepo();
  assert.equal(everRequired(root, 'yok-boyle-branch', 'docs/analysis/bf/BF-012-x.md'), false);
});

test('everRequired: ek açıklamalı Gerekiyor da kilidi açar', () => {
  const root = makeTempRepo();
  const rel = 'docs/analysis/bf/BF-012-x.md';
  git(root, 'checkout', '-q', '-b', 'bf/012-x');
  writeBfDoc(root, rel, 'Gerekiyor (ekran değişiyor)');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekiyor');
  writeBfDoc(root, rel, 'Gerekmiyor');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekmiyor');
  assert.equal(everRequired(root, 'bf/012-x', rel), true);
});

test('everRequired: color.ui always iken de kilidi görür (renk kodları ayıklanır)', () => {
  const root = makeTempRepo();
  git(root, 'config', 'color.ui', 'always');
  const rel = 'docs/analysis/bf/BF-012-x.md';
  git(root, 'checkout', '-q', '-b', 'bf/012-x');
  writeBfDoc(root, rel, 'Gerekiyor');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekiyor');
  writeBfDoc(root, rel, 'Gerekmiyor');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'gerekmiyor');
  assert.equal(everRequired(root, 'bf/012-x', rel), true);
});

test('BF mesajları birebir', () => {
  assert.equal(BF_ONLY_MSG, "bf-start yalnızca bir hata düzeltme (BF) branch'inde çalışır.");
  assert.equal(bfAlreadyStartedMsg('012', 'Onaylandı'), 'BF-012 zaten başlatılmış (durum: Onaylandı).');
  assert.equal(bfNeedsApprovalMsg('012'),
    "BF-012 ekranı veya kullanım sürecini değiştiriyor; kullanıcı onayı gerekiyor ('sdlc approve').");
  assert.equal(bfUnfilledMsg('012'),
    'BF-012 dokümanında kök neden, çözüm ve etki bölümleri doldurulmadan düzeltmeye başlanamaz.');
  assert.equal(bfMergeNeedsApprovalMsg('012'),
    "BF-012 ekranı veya kullanım sürecini değiştiriyor; birleştirmeden önce kullanıcının onayı gerekiyor ('sdlc approve').");
  assert.equal(bfEditNeedsApprovalMsg('012'),
    "BF-012 ekranı veya kullanım sürecini değiştiriyor; koda devam etmeden önce kullanıcının onayı gerekiyor ('sdlc approve').");
  assert.equal(bfNotStartedMsg('012'),
    "BF-012 henüz başlatılmadı. Kök neden ve çözüm yazılıp 'sdlc bf-start' (onay gerekiyorsa 'sdlc approve') çalıştırılmadan kod yazılamaz.");
  assert.equal(bfInvalidApprovalLineMsg('012'),
    'BF-012 dokümanındaki "Kullanıcı onayı:" satırı eksik veya geçersiz; değeri yalnız Gerekmiyor ya da Gerekiyor olabilir.');
  assert.equal(bfNoApprovalNeededMsg('012'),
    "BF-012 ekranı veya kullanım sürecini değiştirmiyor; onay gerekmez, düzeltmeye 'sdlc bf-start' ile başlanır.");
  assert.equal(bfMergeNotStartedMsg('012'),
    "BF-012 henüz başlatılmadı (durum: Taslak). Önce 'sdlc bf-start' (onay gerekiyorsa 'sdlc approve') çalıştırın.");
  assert.equal(bfDocMissingMsg('012'), 'BF-012 dokümanı bulunamadı (docs/analysis/bf/).');
});
