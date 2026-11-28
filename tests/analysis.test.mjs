import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  crNumberFromBranch, findCrDoc, readStatus, setStatus, extractAcIds,
  nextCrNumber, slugify, upsertIndexRow, APPROVED_STATUSES,
} from '../lib/analysis.mjs';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-an-')); }
function writeCr(root, name) {
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), '# x\n');
  return path.join(dir, name);
}

test('crNumberFromBranch', () => {
  assert.equal(crNumberFromBranch('cr/014-x'), '014');
  assert.equal(crNumberFromBranch('main'), null);
  assert.equal(crNumberFromBranch('cr/14-x'), null);
});

test('findCrDoc', () => {
  const root = tmp();
  assert.equal(findCrDoc(root, '001'), null);
  const p = writeCr(root, 'CR-001-fatura.md');
  writeCr(root, '_SABLON.md');
  assert.equal(findCrDoc(root, '001'), p);
  assert.equal(findCrDoc(root, '002'), null);
  const q = writeCr(root, 'CR-002.md');
  assert.equal(findCrDoc(root, '002'), q);
});

test('readStatus', () => {
  assert.equal(readStatus('# a\nDurum:   Taslak  \nx'), 'Taslak');
  assert.equal(readStatus('yok'), null);
});

test('setStatus idempotent approver/date', () => {
  const md = '# CR\nDurum: Taslak\n\nmetin\n';
  const a = setStatus(md, 'Onaylandı', { approver: 'Ali', date: '2026-11-28' });
  const b = setStatus(a, 'Onaylandı', { approver: 'Veli', date: '2026-11-29' });
  assert.equal((b.match(/^Onaylayan:/gm) || []).length, 1);
  assert.equal((b.match(/^Tarih:/gm) || []).length, 1);
  assert.match(b, /^Durum: Onaylandı\nOnaylayan: Veli\nTarih: 2026-11-29\n/m);
  const c = setStatus(b, 'Geliştirmede');
  assert.match(c, /Onaylayan: Veli/);
  assert.equal(readStatus(c), 'Geliştirmede');
  assert.throws(() => setStatus('yok', 'Taslak'), /Durum/);
});

test('extractAcIds', () => {
  assert.deepEqual(extractAcIds('AC-001-02 AC-001-01 AC-001-02 AC-1-1'), ['AC-001-01', 'AC-001-02']);
});

test('nextCrNumber', () => {
  const root = tmp();
  assert.equal(nextCrNumber(root, []), '001');
  writeCr(root, 'CR-001-a.md');
  writeCr(root, 'CR-003-b.md');
  assert.equal(nextCrNumber(root, ['main', 'cr/005-y']), '006');
  const r2 = tmp();
  writeCr(r2, 'CR-000-setup.md');
  assert.equal(nextCrNumber(r2, []), '001');
});

test('slugify', () => {
  assert.equal(slugify('Fatura PDF İndirme Şimdi!'), 'fatura-pdf-indirme-simdi');
  assert.equal(slugify('çğıöşü ÇĞÖŞÜ'), 'cgiosu-cgosu');
  assert.equal(slugify('  --a--b--  '), 'a-b');
  const s = slugify('a'.repeat(39) + ' bbbb');
  assert.ok(s.length <= 40 && !s.endsWith('-'));
});

test('upsertIndexRow', () => {
  const header = '# Index\n\n| No | Başlık | Durum | Tarih |\n|---|---|---|---|\n';
  const r1 = upsertIndexRow(header, { nnn: '001', title: 'A', status: 'Taslak', date: '2026-11-28' });
  const r2 = upsertIndexRow(r1, { nnn: '002', title: 'B', status: 'Taslak', date: '2026-11-28' });
  const r3 = upsertIndexRow(r2, { nnn: '001', title: 'A', status: 'Onaylandı', date: '2026-11-29' });
  assert.equal((r3.match(/^\| CR-/gm) || []).length, 2);
  assert.match(r3, /\| CR-001 \| A \| Onaylandı \| 2026-11-29 \|/);
  assert.ok(r3.indexOf('CR-001') < r3.indexOf('CR-002'));
  const r4 = upsertIndexRow('# Boş\n', { nnn: '001', title: 'A', status: 'Taslak', date: 'd' });
  assert.match(r4, /\| No \| Başlık \| Durum \| Tarih \|\n\|---\|---\|---\|---\|\n\| CR-001 \| A \| Taslak \| d \|/);
});

test('APPROVED_STATUSES', () => {
  assert.deepEqual([...APPROVED_STATUSES], ['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']);
});
