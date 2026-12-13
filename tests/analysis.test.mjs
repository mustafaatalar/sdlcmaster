import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  crNumberFromBranch, findCrDoc, readStatus, setStatus, extractAcIds,
  nextCrNumber, slugify, upsertIndexRow, APPROVED_STATUSES, markLive,
  WORK_KINDS, workItemFromBranch, hasBrd, hasNonSetupCr,
  ID_PART_SRC, numberOf, pickWorkDoc, workDocSlug,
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

test('kimlik parçası: ID_PART_SRC ve numberOf', () => {
  assert.equal(ID_PART_SRC, '\\d{3}(?:[a-z]{2,4})?');
  const re = new RegExp(`^${ID_PART_SRC}$`);
  for (const id of ['016', '016ma', '001abcd']) assert.match(id, re);
  for (const id of ['016m', '016abcde', '016MA', '16ma']) assert.doesNotMatch(id, re);
  assert.equal(numberOf('016'), 16);
  assert.equal(numberOf('016ma'), 16);
});

test('workItemFromBranch: eski ve kişi kodlu biçim; geçersizler null', () => {
  assert.deepEqual(workItemFromBranch('cr/016ma-indirim'), { kind: 'cr', number: '016ma', prefix: 'CR' });
  assert.deepEqual(workItemFromBranch('bf/017tu-y'), { kind: 'bf', number: '017tu', prefix: 'BF' });
  for (const b of ['cr/016m-x', 'cr/016abcde-x', 'cr/016MA-x', 'cr/016ma', 'cr/016ma_', 'main', null]) {
    assert.equal(workItemFromBranch(b), null);
  }
  assert.equal(crNumberFromBranch('cr/016ma-x'), '016ma');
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

test('pickWorkDoc: tam kimlik eşleşir (016 ≠ 016ma)', () => {
  const names = ['CR-016-a.md', 'CR-016ma-b.md'];
  assert.equal(pickWorkDoc(names, 'cr', '016'), 'CR-016-a.md');
  assert.equal(pickWorkDoc(names, 'cr', '016ma'), 'CR-016ma-b.md');
  assert.equal(pickWorkDoc(names, 'cr', '017'), null);
});

test('workDocSlug: kişi kodlu dosya adından ad kısmı', () => {
  assert.equal(workDocSlug('/x/CR-016-indirim.md', 'CR'), 'indirim');
  assert.equal(workDocSlug('/x/CR-016ma-indirim.md', 'CR'), 'indirim');
  assert.equal(workDocSlug('/x/CR-016ma.md', 'CR'), '');
});

test('readStatus', () => {
  assert.equal(readStatus('# a\nDurum:   Taslak  \nx'), 'Taslak');
  assert.equal(readStatus('yok'), null);
  assert.equal(readStatus('# a\nDurum:\nOnaylandı\n'), null);
  assert.equal(readStatus('# a\nDurum:   \nOnaylandı\n'), null);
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

test('extractAcIds: kişi kodlu kimlikler', () => {
  assert.deepEqual(extractAcIds('AC-016ma-01 AC-001-02 AC-016-03'), ['AC-001-02', 'AC-016-03', 'AC-016ma-01']);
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

test('nextCrNumber: kişi kodlu kimliklerde sayı kısmı; uzak dal da sayılır', () => {
  const root = tmp();
  writeCr(root, 'CR-016ma-indirim.md');
  writeCr(root, 'CR-016tu-iade.md');
  assert.equal(nextCrNumber(root, []), '017');
  assert.equal(nextCrNumber(root, ['origin/cr/018ma-x']), '019');
});

test('slugify', () => {
  assert.equal(slugify('Fatura PDF İndirme Şimdi!'), 'fatura-pdf-indirme-simdi');
  assert.equal(slugify('çğıöşü ÇĞÖŞÜ'), 'cgiosu-cgosu');
  assert.equal(slugify('  --a--b--  '), 'a-b');
  const s = slugify('a'.repeat(39) + ' bbbb');
  assert.ok(s.length <= 40 && !s.endsWith('-'));
});

test('upsertIndexRow', () => {
  const header = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n';
  const r1 = upsertIndexRow(header, { nnn: '001', title: 'A', status: 'Taslak', date: '2026-11-28' });
  assert.match(r1, /^\| CR-001 \| A \| Taslak \| 2026-11-28 \| \|$/m);
  const r2 = upsertIndexRow(r1, { nnn: '002', title: 'B', status: 'Taslak', date: '2026-11-28' });
  const filled = r2.replace('| CR-001 | A | Taslak | 2026-11-28 | |', '| CR-001 | A | Taslak | 2026-11-28 | Sipariş, Fatura |');
  const r3 = upsertIndexRow(filled, { nnn: '001', title: 'A', status: 'Onaylandı', date: '2026-11-29' });
  assert.equal((r3.match(/^\| CR-/gm) || []).length, 2);
  assert.match(r3, /^\| CR-001 \| A \| Onaylandı \| 2026-11-29 \| Sipariş, Fatura \|$/m);
  assert.ok(r3.indexOf('CR-001') < r3.indexOf('CR-002'));
  const r4 = upsertIndexRow('# Boş\n', { nnn: '001', title: 'A', status: 'Taslak', date: 'd' });
  assert.match(r4, /\| No \| Başlık \| Durum \| Tarih \| Etkilenen modüller \|\n\|---\|---\|---\|---\|---\|\n\| CR-001 \| A \| Taslak \| d \| \|/);
  const pipe = upsertIndexRow(header, { nnn: '003', title: 'a | b', status: 'Taslak', date: 'd' });
  assert.match(pipe, /^\| CR-003 \| a \\\| b \| Taslak \| d \| \|$/m);
  assert.match(upsertIndexRow(pipe, { nnn: '003', title: 'a | b', status: 'Onaylandı', date: 'e' }), /^\| CR-003 \| a \\\| b \| Onaylandı \| e \| \|$/m);
});

test('upsertIndexRow: eski 4 sütunlu INDEX ilk güncellemede 5 sütuna yükseltilir', () => {
  const old = '# Index\n\n| No | Başlık | Durum | Tarih |\n|---|---|---|---|\n| CR-000 | Kurulum | Onaylandı | 2026-11-01 |\n';
  const r = upsertIndexRow(old, { nnn: '001', title: 'Yeni', status: 'Taslak', date: '2026-11-28' });
  assert.equal(r, '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n'
    + '| CR-000 | Kurulum | Onaylandı | 2026-11-01 | |\n| CR-001 | Yeni | Taslak | 2026-11-28 | |\n');
  const u = upsertIndexRow(old, { nnn: '000', title: 'Kurulum', status: 'Canlıda (dev)', date: '2026-11-28' });
  assert.match(u, /^\| CR-000 \| Kurulum \| Canlıda \(dev\) \| 2026-11-28 \| \|$/m);
  assert.doesNotMatch(u, /\| Tarih \|\n/);
});

test('upsertIndexRow: kişi kodlu satır eklenir/güncellenir, eski satıra dokunulmaz', () => {
  const header = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n';
  const old = `${header}| CR-016 | Eski | Taslak | 2026-12-01 | |\n`;
  const added = upsertIndexRow(old, { nnn: '016ma', title: 'Yeni', status: 'Taslak', date: '2026-12-02' });
  assert.match(added, /^\| CR-016 \| Eski \| Taslak \| 2026-12-01 \| \|$/m);
  assert.match(added, /^\| CR-016ma \| Yeni \| Taslak \| 2026-12-02 \| \|$/m);
  const updated = upsertIndexRow(added, { nnn: '016ma', title: 'Yeni', status: 'Onaylandı', date: '2026-12-03' });
  assert.equal((updated.match(/^\| CR-016ma /gm) || []).length, 1);
  assert.match(updated, /^\| CR-016ma \| Yeni \| Onaylandı \| 2026-12-03 \| \|$/m);
  assert.match(updated, /^\| CR-016 \| Eski \| Taslak \| 2026-12-01 \| \|$/m);
});

test('upsertIndexRow: aynı kimlikli satırlar başlıkla seçilir; eşleşme yoksa hata', () => {
  const header = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n';
  const index = `${header}| CR-016 | Rapor | Onaylandı | 2026-12-13 | |\n| CR-016 | İndirim | Onaylandı | 2026-12-13 | |\n`;
  const updated = upsertIndexRow(index, { nnn: '016', title: 'İndirim', status: 'Geliştirmede', date: '2026-12-14' });
  assert.match(updated, /^\| CR-016 \| Rapor \| Onaylandı \| 2026-12-13 \| \|$/m);
  assert.match(updated, /^\| CR-016 \| İndirim \| Geliştirmede \| 2026-12-14 \| \|$/m);
  assert.equal((updated.match(/^\| CR-016 /gm) || []).length, 2);
  assert.throws(
    () => upsertIndexRow(index, { nnn: '016', title: 'Başka', status: 'Geliştirmede', date: 'd' }),
    { message: "INDEX'te CR-016 satırı belirsiz; INDEX'i elle düzeltin." },
  );
});

test('APPROVED_STATUSES', () => {
  assert.deepEqual([...APPROVED_STATUSES], ['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']);
});

test('bf iş türü: WORK_KINDS, dal ayrıştırma, ortak numara ve INDEX satırı', () => {
  assert.deepEqual(WORK_KINDS.bf, { kind: 'bf', prefix: 'BF', dir: 'docs/analysis/bf', branch: 'bf' });
  assert.deepEqual(workItemFromBranch('bf/012-toplam'), { kind: 'bf', number: '012', prefix: 'BF' });
  assert.equal(workItemFromBranch('bf/12-toplam'), null);

  const root = tmp();
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BF-012-toplam.md'), '# BF-012 — Toplam\n');
  assert.equal(nextCrNumber(root, []), '013');
  const out = upsertIndexRow('# Index\n', { nnn: '012', title: 'Toplam', status: 'Taslak', date: '2026-12-09', prefix: 'BF' });
  assert.match(out, /^\| BF-012 \| Toplam \| Taslak \| 2026-12-09 \| \|$/m);
});

test('yalnız BF olan proje BRD/CR var sayılmaz; numara sırası ortaktır', () => {
  const root = tmp();
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BF-004-hata.md'), '# BF-004\n');
  assert.equal(hasBrd(root, []), false);
  assert.equal(hasNonSetupCr(root, []), false);
  assert.equal(nextCrNumber(root, ['bf/012-toplam']), '013');
});

test('markLive: BF işi de Canlıda (dev) olur', () => {
  const root = tmp();
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BF-012-toplam.md'), '# BF-012 — Toplam\n\nDurum: Geliştirmede\n');
  const index = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n'
    + '| BF-012 | Toplam | Geliştirmede | 2026-12-09 | |\n';
  fs.writeFileSync(path.join(root, 'docs', 'analysis', 'INDEX.md'), index);
  assert.deepEqual(markLive(root, '2026-12-10'), ['BF-012']);
  assert.equal(readStatus(fs.readFileSync(path.join(dir, 'BF-012-toplam.md'), 'utf8')), 'Canlıda (dev)');
});

test('markLive: onaylı/geliştirmede/önizlemede işler Canlıda (dev) olur; Taslak ve 000 değişmez', () => {
  const root = tmp();
  const put = (kind, name, title, status) => {
    const dir = path.join(root, 'docs', 'analysis', kind);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), `# ${name.slice(0, name.indexOf('-', 4))} — ${title}\n\nDurum: ${status}\n\nmetin\n`);
  };
  put('brd', 'BRD-001-egitim.md', 'Eğitim', 'Geliştirmede');
  put('cr', 'CR-002-indirim.md', 'İndirim', 'Önizlemede');
  put('cr', 'CR-003-rapor.md', 'Rapor', 'Taslak');
  put('cr', 'CR-000-sdlc-kurulum.md', 'SDLC kurulumu', 'Onaylandı');
  put('cr', '_SABLON.md', 'şablon', 'Onaylandı');
  const index = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n'
    + '| CR-000 | SDLC kurulumu | Onaylandı | 2026-11-01 | |\n| BRD-001 | Eğitim | Geliştirmede | 2026-11-02 | Kayıt |\n'
    + '| CR-002 | İndirim | Önizlemede | 2026-11-03 | |\n| CR-003 | Rapor | Taslak | 2026-11-04 | |\n';
  fs.writeFileSync(path.join(root, 'docs', 'analysis', 'INDEX.md'), index);

  assert.deepEqual(markLive(root, '2026-11-29'), ['BRD-001', 'CR-002']);
  const read = (kind, name) => readStatus(fs.readFileSync(path.join(root, 'docs', 'analysis', kind, name), 'utf8'));
  assert.equal(read('brd', 'BRD-001-egitim.md'), 'Canlıda (dev)');
  assert.equal(read('cr', 'CR-002-indirim.md'), 'Canlıda (dev)');
  assert.equal(read('cr', 'CR-003-rapor.md'), 'Taslak');
  assert.equal(read('cr', 'CR-000-sdlc-kurulum.md'), 'Onaylandı');
  assert.equal(read('cr', '_SABLON.md'), 'Onaylandı');
  const idx = fs.readFileSync(path.join(root, 'docs', 'analysis', 'INDEX.md'), 'utf8');
  assert.match(idx, /^\| BRD-001 \| Eğitim \| Canlıda \(dev\) \| 2026-11-29 \| Kayıt \|$/m);
  assert.match(idx, /^\| CR-002 \| İndirim \| Canlıda \(dev\) \| 2026-11-29 \| \|$/m);
  assert.match(idx, /^\| CR-003 \| Rapor \| Taslak \| 2026-11-04 \| \|$/m);
  assert.match(idx, /^\| CR-000 \| SDLC kurulumu \| Onaylandı \| 2026-11-01 \| \|$/m);
  assert.equal((idx.match(/Canlıda \(dev\)/g) || []).length, 2);
  assert.deepEqual(markLive(root, '2026-11-30'), []);
});

test('markLive: kişi kodlu kimlik Canlıda (dev) olur, eski satır değişmez', () => {
  const root = tmp();
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BF-012tu-toplam.md'), '# BF-012tu — Toplam\n\nDurum: Geliştirmede\n');
  const index = '# Index\n\n| No | Başlık | Durum | Tarih | Etkilenen modüller |\n|---|---|---|---|---|\n'
    + '| BF-012tu | Toplam | Geliştirmede | 2026-12-09 | |\n| BF-012 | Eski | Geliştirmede | 2026-12-09 | |\n';
  fs.writeFileSync(path.join(root, 'docs', 'analysis', 'INDEX.md'), index);
  assert.deepEqual(markLive(root, '2026-12-10'), ['BF-012tu']);
  assert.equal(readStatus(fs.readFileSync(path.join(dir, 'BF-012tu-toplam.md'), 'utf8')), 'Canlıda (dev)');
  const idx = fs.readFileSync(path.join(root, 'docs', 'analysis', 'INDEX.md'), 'utf8');
  assert.match(idx, /^\| BF-012tu \| Toplam \| Canlıda \(dev\) \| 2026-12-10 \| \|$/m);
  assert.match(idx, /^\| BF-012 \| Eski \| Geliştirmede \| 2026-12-09 \| \|$/m);
});
