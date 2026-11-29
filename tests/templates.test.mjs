import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readStatus, extractAcIds } from '../lib/analysis.mjs';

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
