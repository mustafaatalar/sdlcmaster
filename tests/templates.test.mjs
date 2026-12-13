import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStatus, extractAcIds } from '../lib/analysis.mjs';
import { parseDesign, readDesignApproval, DESIGN_TEMPLATE_SENTENCE } from '../lib/design.mjs';

const T = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project');
const read = (p) => fs.readFileSync(path.join(T, p), 'utf8');

const HEADINGS = [
  '## 1. Özet ve iş ihtiyacı (neden)',
  '## 2. Paydaşlar / etkilenen kullanıcı rolleri',
  '## 3. Mevcut durum (as-is) → hedef durum (to-be)',
  '## 4. Kapsam ve kapsam dışı',
  '## 5. Fonksiyonel gereksinimler',
  '## 6. Fonksiyonel olmayan gereksinimler (performans, güvenlik, yetki)',
  '## 7. Etki analizi',
  '## 8. Kabul kriterleri',
  '## 9. Riskler ve varsayımlar',
  '## 10. Açık sorular',
  '## 11. Durum bloğu',
];

test('_SABLON.md: durum Taslak, AC yer tutucusu desen dışı', () => {
  const md = read('docs/analysis/cr/_SABLON.md');
  assert.equal(readStatus(md), 'Taslak');
  assert.deepEqual(extractAcIds(md), []);
  assert.match(md, /AC-NNN-01/);
  assert.doesNotMatch(md, /^Onaylayan:/m);
});

test('_SABLON.md: 11 bölüm başlığı tam metinle var', () => {
  const lines = read('docs/analysis/cr/_SABLON.md').split('\n');
  for (const h of HEADINGS) assert.ok(lines.includes(h), `eksik başlık: ${h}`);
});

test('CLAUDE.md gerekli kuralları içerir', () => {
  const md = read('CLAUDE.md');
  for (const s of ['@docs/sdlc/lessons.md', 'sdlc:cr-analysis', 'superpowers:writing-plans', 'docs/analysis/INDEX.md', 'ssh', 'Write',
    'sdlc deploy', 'superpowers:brainstorming` yerine `sdlc:brd-analysis']) {
    assert.ok(md.includes(s), s);
  }
  assert.doesNotMatch(md, /henüz kurulu değil/, 'eski deploy cümlesi kalmamalı');
});

test('.gitignore gizli değerleri ve önizleme override dosyasını dışlar', () => {
  const lines = read('.gitignore').split(/\r?\n/).map((l) => l.trim());
  for (const s of ['.sdlc/secrets.env', '.sdlc/*.override.yml']) assert.ok(lines.includes(s), `${s} .gitignore içinde olmalı`);
});

test('INDEX.md tablo başlığı ve config şablonu', () => {
  assert.match(read('docs/analysis/INDEX.md'), /^\| No \| Başlık \| Durum \| Tarih \| Etkilenen modüller \|\n\|---\|---\|---\|---\|---\|$/m);
  const cfg = JSON.parse(read('.sdlc/config.json'));
  assert.equal(cfg.testCommand, '{{testCommand}}');
});

const DESIGN_HEADINGS = [
  '## 1. Genel izlenim ve hedef kullanıcı',
  '## 2. Renkler',
  '## 3. Yazı',
  '## 4. Boşluk ve ızgara',
  '## 5. Sayfa iskeleti',
  '## 6. Bileşenler',
  '## 7. Etkileşim ve kullanım',
  '## 8. Örnek sayfalar',
  '## 9. Geri bildirim geçmişi',
];

test('tasarim.md: şablon sayılır, durum satırları ve 9 bölüm yönlendirmesi var', () => {
  const md = read('docs/design/tasarim.md');
  assert.equal(parseDesign(md).exists, false);
  assert.match(md, /^Kaynak: Yeni tasarım$/m);
  assert.match(md, /^Durum: Taslak$/m);
  const lines = md.split('\n');
  assert.ok(lines.includes(DESIGN_TEMPLATE_SENTENCE), 'şablon cümlesi kendi paragrafında birebir olmalı');
  for (const h of DESIGN_HEADINGS) {
    const i = lines.indexOf(h);
    assert.ok(i >= 0, `eksik başlık: ${h}`);
    const next = lines.slice(i + 1).find((l) => l.trim() !== '');
    assert.ok(next !== undefined, `${h} altında yönlendirme satırı yok`);
    assert.doesNotMatch(next, /^#/, `${h} altında yönlendirme yerine başlık var`);
  }
  assert.ok(fs.existsSync(path.join(T, 'docs/design/ornekler/.gitkeep')), 'ornekler/.gitkeep yok');
});

test('kurallar.md: başlık ve her oturumda yüklenme açıklaması', () => {
  const md = read('docs/design/kurallar.md');
  assert.match(md, /^# Tasarım Kuralları$/m);
  for (const s of ['her oturumda', 'yeni geliştirmede', "CR'larda", 'sdlc design-rule']) {
    assert.ok(md.includes(s), `kurallar.md "${s}" içermeli`);
  }
});

test('CLAUDE.md tasarım bloğunu ve çalışma kurallarını içerir', () => {
  const md = read('CLAUDE.md');
  const lines = md.split('\n');
  const lessons = lines.indexOf('@docs/sdlc/lessons.md');
  const header = lines.indexOf('## Tasarım kuralları');
  assert.ok(lessons >= 0 && header > lessons, 'tasarım bloğu derslerden sonra olmalı');
  assert.equal(lines[header + 2], '@docs/design/kurallar.md');
  const rule1 = '- Ön yüz değişiklikleri docs/design/tasarim.md, docs/design/kurallar.md ve docs/design/ornekler/ altındaki onaylı örneklere birebir uyar; kullanıcı açıkça istemedikçe mevcut görünüm değiştirilmez.';
  const rule2 = '- Görünüm veya kullanım hakkındaki her geri bildirim sdlc:ui-design ile tasarım dosyalarına işlenir.';
  assert.ok(lines.includes(rule1), 'birinci tasarım çalışma kuralı yok');
  assert.ok(lines.includes(rule2), 'ikinci tasarım çalışma kuralı yok');
});

const BUGFIX_RULE = '- Yazılım hataları için `sdlc:bugfix` kullanılır; çözüm ekranı veya kullanım sürecini değiştirmiyorsa analiz onayı beklenmez, birleştirme için kullanıcıya sorulur.';
const BG_RULE = '- Arka planda çalışan her iş `sdlc bg` ile, süre sınırı (`--timeout`) ve mutlak yollu girdilerle (`--input`) başlatılır; Claude\'un yazdığı betikler hata olunca durur (`set -euo pipefail`) ve girdilerini başta denetler.';

test('CLAUDE.md arka plan işleri kuralını birebir ve son çalışma kuralı olarak içerir', () => {
  const lines = read('CLAUDE.md').split('\n');
  assert.ok(lines.includes(BG_RULE), 'arka plan kuralı yok');
  assert.equal(lines.findLastIndex((l) => l.startsWith('- ')), lines.indexOf(BG_RULE), 'arka plan kuralı son çalışma kuralı olmalı');
});

test('CLAUDE.md bugfix kuralını arka plan kuralından hemen önce içerir', () => {
  const lines = read('CLAUDE.md').split('\n');
  assert.ok(lines.includes(BUGFIX_RULE), 'bugfix çalışma kuralı yok');
  assert.equal(lines.indexOf(BG_RULE), lines.indexOf(BUGFIX_RULE) + 1, 'arka plan kuralı bugfix kuralından sonra olmalı');
});

test('.sdlc/config.json frontendPaths alanını acceptanceCommand sonrası taşır', () => {
  const cfg = JSON.parse(read('.sdlc/config.json'));
  assert.deepEqual(cfg.frontendPaths, []);
  const keys = Object.keys(cfg);
  assert.equal(keys[keys.indexOf('acceptanceCommand') + 1], 'frontendPaths');
});

test('CR şablonu: Açan ve Tasarım onayı Durum satırının altında sırayla, Gerekmiyor', () => {
  const md = read('docs/analysis/cr/_SABLON.md');
  const lines = md.split('\n');
  const i = lines.findIndex((l) => l.startsWith('Durum:'));
  assert.ok(i >= 0, 'Durum satırı yok');
  assert.equal(lines[i + 1], 'Açan: {{ACAN}}');
  assert.equal(lines[i + 2], 'Tasarım onayı: Gerekmiyor');
  assert.equal(readDesignApproval(md), 'Gerekmiyor');
});

test('CR, BRD ve BF şablonlarında Açan: {{ACAN}} Durum satırının hemen altında', () => {
  for (const rel of ['docs/analysis/cr/_SABLON.md', 'docs/analysis/brd/_SABLON.md', 'docs/analysis/bf/_SABLON.md']) {
    const lines = read(rel).split('\n');
    const i = lines.findIndex((l) => l.startsWith('Durum:'));
    assert.ok(i >= 0, `${rel}: Durum satırı yok`);
    assert.equal(lines[i + 1], 'Açan: {{ACAN}}', `${rel}: Açan satırı Durum'un hemen altında olmalı`);
  }
});

test('BRD şablonunda Tasarım onayı satırı yok', () => {
  assert.doesNotMatch(read('docs/analysis/brd/_SABLON.md'), /Tasarım onayı/);
});

const BF_HEADINGS = [
  '## 1. Belirti',
  '## 2. Nasıl tekrarlanır',
  '## 3. Beklenen davranış ve kaynağı',
  '## 4. Kök neden',
  '## 5. Çözüm',
  '## 6. Ekrana ve kullanım sürecine etkisi',
  '## 7. Etki analizi',
  '## 8. Kabul kriterleri',
  '## 9. Durum bloğu',
];

test('BF şablonu: 9 bölüm başlığı, başlık satırları ve AC örneği', () => {
  const md = read('docs/analysis/bf/_SABLON.md');
  assert.match(md, /^# BF-\{\{NNN\}\} — \{\{BASLIK\}\}$/m);
  const lines = md.split('\n');
  for (const h of BF_HEADINGS) assert.ok(lines.includes(h), `eksik başlık: ${h}`);
  assert.equal(readStatus(md), 'Taslak');
  assert.match(md, /^Tasarım onayı: Gerekmiyor$/m);
  assert.match(md, /^Kullanıcı onayı: Gerekmiyor$/m);
  assert.match(md, /AC-NNN-01: Given/);
});

test('INDEX açıklama cümlesi BF\'i anar', () => {
  assert.ok(read('docs/analysis/INDEX.md').includes(
    'Bu projedeki tüm iş analizlerinin listesi: ilk iş gereksinimleri dokümanı (BRD), sonraki değişiklik talepleri (CR) ve hata düzeltmeleri (BF); her biri için numara, başlık, durum, tarih ve etkilenen modüller burada tutulur.',
  ));
});
