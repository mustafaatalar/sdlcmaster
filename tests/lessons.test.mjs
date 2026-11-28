import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { appendLesson } from '../lib/lessons.mjs';
import { makeTempRepo } from './helpers.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');

test('iki ders sırayla eklenir, mevcut içerik korunur', () => {
  const head = '# Projeye Özel Dersler\n\nAçıklama.\n';
  let md = appendLesson(head, { date: '2026-11-01', who: 'Ayşe', context: 'Birinci', rule: 'Kural bir' });
  md = appendLesson(md, { date: '2026-11-02', who: 'Can', context: 'İkinci', rule: 'Kural iki' });
  assert.ok(md.startsWith(head));
  assert.ok(md.indexOf('### 2026-11-01 — Birinci') < md.indexOf('### 2026-11-02 — İkinci'));
  assert.match(md, /- Kim: Ayşe\n- Kural: Kural bir\n/);
  assert.match(md, /- Kim: Can\n- Kural: Kural iki\n$/);
});

test('araya tam bir boş satır girer ve tek satırsonu ile biter', () => {
  const md = appendLesson('# Başlık\n\n\n', { date: '2026-11-01', who: 'A', context: 'B', rule: 'C' });
  assert.equal(md, '# Başlık\n\n### 2026-11-01 — B\n- Kim: A\n- Kural: C\n');
  const md2 = appendLesson(md, { date: '2026-11-02', who: 'A', context: 'D', rule: 'E' });
  assert.ok(md2.includes('- Kural: C\n\n### 2026-11-02 — D'));
  assert.ok(md2.endsWith('E\n') && !md2.endsWith('\n\n'));
});

test('çok satırlı bağlam ve kural tek satıra indirilir', () => {
  const md = appendLesson('x\n', { date: '2026-11-01', who: 'A', context: 'bir\n iki', rule: 'a\r\n\n  b' });
  assert.ok(md.includes('— bir iki\n'));
  assert.ok(md.includes('- Kural: a b\n'));
});

test('CLI: lessons.md yoksa şablondan oluşturur ve ekler', () => {
  const dir = makeTempRepo();
  const file = path.join(dir, 'docs', 'sdlc', 'lessons.md');
  assert.equal(fs.existsSync(file), false);
  const r = spawnSync('node', [BIN, 'lesson', '--context', 'Deneme', '--rule', 'Önce test yaz'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.path, 'docs/sdlc/lessons.md');
  assert.equal(out.who, 'Test Kullanici');
  assert.match(out.date, /^\d{4}-\d{2}-\d{2}$/);
  const md = fs.readFileSync(file, 'utf8');
  assert.ok(md.startsWith('# Projeye Özel Dersler'));
  assert.ok(md.includes(`### ${out.date} — Deneme\n- Kim: Test Kullanici\n- Kural: Önce test yaz\n`));
});

test('CLI: --context veya --rule eksikse hata verir', () => {
  const dir = makeTempRepo();
  const r = spawnSync('node', [BIN, 'lesson', '--context', 'x'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--rule/);
});
