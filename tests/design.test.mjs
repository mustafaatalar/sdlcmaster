import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, git } from './helpers.mjs';
import {
  DESIGN_REL,
  RULES_REL,
  SAMPLES_REL,
  DESIGN_TEMPLATE_SENTENCE,
  DESIGN_APPROVAL_VALUES,
  DESIGN_NOT_APPROVED_MSG,
  SCREEN_NOT_APPROVED_MSG,
  parseDesign,
  readDesign,
  setDesignStatus,
  clearApproval,
  readDesignApproval,
  setDesignApproval,
  frontendCode,
  readFrontendPathsLenient,
  isFrontendPath,
} from '../lib/design.mjs';

const APPROVED = '# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Onaylandı\n';
const DRAFT = '# Tasarım\n\nKaynak: Mevcut koddan çıkarıldı\nDurum: Taslak\n';
const TEMPLATE = `# Tasarım\n\n${DESIGN_TEMPLATE_SENTENCE}\n`;

function designPath(root) {
  return path.join(root, ...DESIGN_REL.split('/'));
}

function writeDesign(root, text) {
  const p = designPath(root);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

function commitAll(root, message) {
  git(root, 'add', '-A');
  git(root, 'commit', '-m', message);
}

test('sabitler brief ile birebir aynı', () => {
  assert.equal(DESIGN_REL, 'docs/design/tasarim.md');
  assert.equal(RULES_REL, 'docs/design/kurallar.md');
  assert.equal(SAMPLES_REL, 'docs/design/ornekler');
  assert.deepEqual([...DESIGN_APPROVAL_VALUES], ['Gerekmiyor', 'Bekliyor', 'Onaylandı']);
});

test('parseDesign null → yok', () => {
  assert.deepEqual(parseDesign(null), { exists: false, source: null, status: null });
});

test('parseDesign şablon cümlesi içeren metin → yok', () => {
  assert.deepEqual(parseDesign(TEMPLATE), { exists: false, source: null, status: null });
});

test('parseDesign kaynak ve durumu okur', () => {
  assert.deepEqual(parseDesign('# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Taslak\n'), {
    exists: true,
    source: 'Yeni tasarım',
    status: 'Taslak',
  });
});

test('CRLF: parseDesign durumu ve readDesignApproval değeri okunur', () => {
  const md = 'Durum: Onaylandı\r\nTasarım onayı: Bekliyor\r\n';
  assert.equal(parseDesign(md).status, 'Onaylandı');
  assert.equal(readDesignApproval(md), 'Bekliyor');
});

test('setDesignApproval CRLF belgede CRLF korur, satırı Durum altına ekler', () => {
  const out = setDesignApproval('# CR\r\n\r\nDurum: Taslak\r\n\r\n## 1', 'Bekliyor');
  assert.ok(out.includes('Durum: Taslak\r\nTasarım onayı: Bekliyor\r\n'), out);
  assert.equal(/(?<!\r)\n/.test(out), false, 'tek başına \\n kalmamalı');
});

test('setDesignApproval var olan satırı değiştirir, satır çoğaltmaz', () => {
  const out = setDesignApproval('Durum: Taslak\nTasarım onayı: Gerekmiyor\n\n## 1\n', 'Bekliyor');
  assert.ok(out.includes('Tasarım onayı: Bekliyor\n'), out);
  assert.equal(out.includes('Gerekmiyor'), false);
  assert.equal(out.match(/^Tasarım onayı:/gm).length, 1);
});

test('setDesignApproval Onaylayan/Tarih satırlarından sonra ekler', () => {
  const md = 'Durum: Onaylandı\nOnaylayan: Ali\nTarih: 2026-01-01\n\n## 1\n';
  const out = setDesignApproval(md, 'Onaylandı');
  assert.ok(out.includes('Tarih: 2026-01-01\nTasarım onayı: Onaylandı\n'), out);
});

test('setDesignApproval Durum satırı yoksa hata fırlatır', () => {
  assert.throws(() => setDesignApproval('# CR\n\n## 1\n', 'Bekliyor'), /Durum/);
});

test('readDesignApproval satır yoksa veya değer tanınmıyorsa Gerekmiyor', () => {
  assert.equal(readDesignApproval('Durum: Taslak\n'), 'Gerekmiyor');
  assert.equal(readDesignApproval('Tasarım onayı: Belki\n'), 'Gerekmiyor');
});

test('clearApproval Onaylayan/Tarih satırlarını siler, diğerleri kalır', () => {
  const md = 'Durum: Onaylandı\nOnaylayan: Ali\nTarih: 2026-01-01\nKaynak: Yeni tasarım\n';
  assert.equal(clearApproval(md), 'Durum: Onaylandı\nKaynak: Yeni tasarım\n');
  const crlf = 'Durum: Onaylandı\r\nOnaylayan: Ali\r\nTarih: 2026-01-01\r\n';
  assert.equal(clearApproval(crlf), 'Durum: Onaylandı\r\n');
});

test('setDesignStatus setStatus gibi davranır', () => {
  const out = setDesignStatus('Durum: Taslak\n', 'Onaylandı', { approver: 'Ali', date: '2026-01-01' });
  assert.ok(out.includes('Durum: Onaylandı\n'));
  assert.ok(out.includes('Onaylayan: Ali\n'));
  assert.ok(out.includes('Tarih: 2026-01-01\n'));
});

test('clearApproval yalnız başlıktaki Onaylayan/Tarih satırlarını siler; gövdedekiler kalır', () => {
  const md = [
    '# Tasarım',
    '',
    'Kaynak: Yeni tasarım',
    'Durum: Onaylandı',
    'Onaylayan: Ali',
    'Tarih: 2026-01-01',
    '',
    '## 9. Geri bildirim geçmişi',
    '',
    'Tarih: 2026-11-10',
    'Onaylayan: Ayşe',
    '',
  ].join('\n');
  assert.equal(
    clearApproval(md),
    [
      '# Tasarım',
      '',
      'Kaynak: Yeni tasarım',
      'Durum: Onaylandı',
      '',
      '## 9. Geri bildirim geçmişi',
      '',
      'Tarih: 2026-11-10',
      'Onaylayan: Ayşe',
      '',
    ].join('\n'),
  );
});

test('clearApproval başlığın son satırıysa gövdeyle arada fazladan satır bırakmaz', () => {
  assert.equal(
    clearApproval('Durum: Onaylandı\nOnaylayan: Ali\nTarih: 2026-01-01\n## 1\n'),
    'Durum: Onaylandı\n## 1\n',
  );
  assert.equal(clearApproval('Durum: Onaylandı\nOnaylayan: Ali\nTarih: 2026-01-01'), 'Durum: Onaylandı\n');
});

test('setDesignStatus: Tarih yalnız gövdedeyse başlığa Onaylayan/Tarih ekler, gövde değişmez', () => {
  const md = [
    '# Tasarım',
    '',
    'Kaynak: Yeni tasarım',
    'Durum: Taslak',
    '',
    '## 9. Geri bildirim geçmişi',
    '',
    'Tarih: 2026-11-10',
    '',
  ].join('\n');
  assert.equal(
    setDesignStatus(md, 'Onaylandı', { approver: 'Ali', date: '2026-12-01' }),
    [
      '# Tasarım',
      '',
      'Kaynak: Yeni tasarım',
      'Durum: Onaylandı',
      'Onaylayan: Ali',
      'Tarih: 2026-12-01',
      '',
      '## 9. Geri bildirim geçmişi',
      '',
      'Tarih: 2026-11-10',
      '',
    ].join('\n'),
  );
});

test("setDesignStatus: Durum yalnız gövdedeyse hata verir, gövdeye yazmaz", () => {
  assert.throws(() => setDesignStatus('# Tasarım\n\n## 1\n\nDurum: Taslak\n', 'Onaylandı'), /Durum/);
});

test('parseDesign gövdedeki Durum/Kaynak satırlarını başlık sanmaz', () => {
  assert.deepEqual(parseDesign('# Tasarım\n\n## 1. Genel\n\nKaynak: Gövdeden\nDurum: Onaylandı\n'), {
    exists: true,
    source: null,
    status: null,
  });
  assert.equal(parseDesign('# Tasarım\n\nDurum: Taslak\n\n## 1. Genel\n\nDurum: Onaylandı\n').status, 'Taslak');
});

test('CRLF: setDesignStatus eklenen satırlarda CRLF korur, gövdeye dokunmaz', () => {
  const md =
    '# Tasarım\r\n\r\nKaynak: Yeni tasarım\r\nDurum: Taslak\r\n\r\n## 9. Geri bildirim geçmişi\r\n\r\nTarih: 2026-11-10\r\n';
  const out = setDesignStatus(md, 'Onaylandı', { approver: 'Ali', date: '2026-12-01' });
  assert.equal(
    out,
    '# Tasarım\r\n\r\nKaynak: Yeni tasarım\r\nDurum: Onaylandı\r\nOnaylayan: Ali\r\nTarih: 2026-12-01\r\n\r\n## 9. Geri bildirim geçmişi\r\n\r\nTarih: 2026-11-10\r\n',
  );
  assert.equal(/(?<!\r)\n/.test(out), false, 'tek başına \\n kalmamalı');
  assert.equal(parseDesign(out).status, 'Onaylandı');
  assert.equal(
    clearApproval(out),
    '# Tasarım\r\n\r\nKaynak: Yeni tasarım\r\nDurum: Onaylandı\r\n\r\n## 9. Geri bildirim geçmişi\r\n\r\nTarih: 2026-11-10\r\n',
  );
});

test('readDesign dosya yok ve main yok → yok, hata yok', () => {
  const root = makeTempRepo({ branch: 'cr/001-x' });
  git(root, 'branch', '-D', 'main');
  assert.deepEqual(readDesign(root), { exists: false, source: null, status: null, from: null });
});

test('readDesign main onaylı, çalışma ağacı şablon → main', () => {
  const root = makeTempRepo();
  writeDesign(root, APPROVED);
  commitAll(root, 'onaylı tasarım');
  git(root, 'checkout', '-b', 'cr/001-x');
  writeDesign(root, TEMPLATE);
  const d = readDesign(root);
  assert.equal(d.from, 'main');
  assert.equal(d.status, 'Onaylandı');
  assert.equal(d.exists, true);
  assert.equal(d.source, 'Yeni tasarım');
});

test('readDesign çalışma ağacında onaylı → worktree', () => {
  const root = makeTempRepo();
  writeDesign(root, APPROVED);
  const d = readDesign(root);
  assert.equal(d.from, 'worktree');
  assert.equal(d.status, 'Onaylandı');
  assert.equal(d.exists, true);
});

test('readDesign ikisi de taslak → çalışma ağacı sonucu', () => {
  const root = makeTempRepo();
  writeDesign(root, DRAFT);
  commitAll(root, 'taslak tasarım');
  git(root, 'checkout', '-b', 'cr/001-x');
  writeDesign(root, DRAFT);
  const d = readDesign(root);
  assert.equal(d.from, 'worktree');
  assert.equal(d.status, 'Taslak');
  assert.equal(d.exists, true);
});

test('frontendCode izlenen dosya varsa true', () => {
  const root = makeTempRepo();
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  fs.writeFileSync(path.join(root, 'web', 'index.html'), '<h1>deneme</h1>\n');
  commitAll(root, 'ön yüz');
  assert.equal(frontendCode(root, ['web/']), true);
});

test('frontendCode yalnız izlenmeyen dosya varsa false', () => {
  const root = makeTempRepo();
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  fs.writeFileSync(path.join(root, 'web', 'index.html'), '<h1>deneme</h1>\n');
  assert.equal(frontendCode(root, ['web/']), false);
});

test('frontendCode boş liste → false', () => {
  assert.equal(frontendCode(makeTempRepo(), []), false);
});

test('kapı mesajları Global Constraints ile birebir aynı', () => {
  assert.equal(
    DESIGN_NOT_APPROVED_MSG,
    'Bu projede ön yüz tasarımı henüz onaylanmadı. Ön yüz dosyalarına dokunmadan önce tasarım yapılmalı ve kullanıcı onaylamalı (sdlc:ui-design).',
  );
  assert.equal(SCREEN_NOT_APPROVED_MSG, "Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design).");
});

test('isFrontendPath önek eşleşmesi', () => {
  assert.equal(isFrontendPath('src/webapp/x.ts', ['src/web/']), false);
  assert.equal(isFrontendPath('src/web/x.ts', ['src/web/']), true);
});

test('isFrontendPath win32 büyük/küçük harf duyarsız, linux duyarlı', () => {
  assert.equal(isFrontendPath('Src/Web/x.ts', ['src/web/'], 'win32'), true);
  assert.equal(isFrontendPath('Src/Web/x.ts', ['src/web/'], 'linux'), false);
});

test('isFrontendPath ters eğik çizgiyi normalize eder', () => {
  assert.equal(isFrontendPath('src/web/x.ts', ['src\\web\\'], 'win32'), true);
});

test('readFrontendPathsLenient okur; okunamayan, geçersiz JSON ve geçersiz değerde [] döner', () => {
  const root = makeTempRepo();
  const configPath = path.join(root, '.sdlc', 'config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  fs.writeFileSync(configPath, JSON.stringify({ ...raw, frontendPaths: ['web/', 'app/'] }));
  assert.deepEqual(readFrontendPathsLenient(root), ['web/', 'app/']);
  fs.writeFileSync(configPath, '{');
  assert.deepEqual(readFrontendPathsLenient(root), []);
  fs.writeFileSync(configPath, JSON.stringify({ ...raw, frontendPaths: 'x' }));
  assert.deepEqual(readFrontendPathsLenient(root), []);
  fs.writeFileSync(configPath, JSON.stringify({ ...raw, frontendPaths: ['/mutlak/'] }));
  assert.deepEqual(readFrontendPathsLenient(root), []);
  assert.deepEqual(readFrontendPathsLenient(makeTempRepo({ sdlc: false })), []);
});
