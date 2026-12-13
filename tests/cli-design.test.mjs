import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';
import { DESIGN_TEMPLATE_SENTENCE } from '../lib/design.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const TPL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project');
const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });
const json = (r) => {
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const sdlcEnv = (cwd, env, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
const posixSkip = process.platform === 'win32' ? 'win32: sahte açıcı POSIX betiği' : false;

// Argümanını SDLC_OPEN_ARG dosyasına yazan sahte tarayıcı açıcısı.
function fakeOpener(dir) {
  const out = path.join(dir, 'acici-arg.txt');
  const script = path.join(dir, 'sahte-acici.sh');
  fs.writeFileSync(script, '#!/bin/sh\nprintf \'%s\' "$1" > "$SDLC_OPEN_ARG"\n', { mode: 0o755 });
  return { script, out };
}

const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const write = (dir, rel, text) => {
  const file = path.join(dir, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const commitAll = (dir, message) => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', message);
};

function project() {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  // Mevcut sistem: baseline doldurulmuş, new-cr/new-brd açılabilir.
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  commitAll(dir, 'şablonlar');
  return dir;
}

const DESIGN_DRAFT = '# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Taslak\n';

// docs/design/ içermeyen, new-cr açılabilen proje (baseline doldurulmuş).
function projectWithoutDesign() {
  const dir = makeTempRepo();
  git(dir, 'config', 'sdlc.kod', 'ma');
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  commitAll(dir, 'mevcut sistem');
  json(sdlc(dir, 'new-cr', '--title', 'Tasarım Kurulumu'));
  return dir;
}

test('design-status: yeni projede ön yüz yok, tasarım yok, iş yok', () => {
  const dir = project();
  assert.deepEqual(json(sdlc(dir, 'design-status')), {
    frontendPaths: [],
    frontendCode: false,
    design: { exists: false, source: null, status: null, from: null },
    cr: null,
  });
});

test('design-status: CR onay satırı ve ön yüz kodu; BRD satırı null', () => {
  const dir = project();
  const cr = json(sdlc(dir, 'new-cr', '--title', 'Tasarım Durumu'));
  let s = json(sdlc(dir, 'design-status'));
  assert.deepEqual(s.cr, { kind: 'cr', number: '001ma', designApproval: 'Gerekmiyor' });

  json(sdlc(dir, 'design-paths', '--set', 'web/'));
  write(dir, 'web/index.html', '<h1>deneme</h1>\n');
  commitAll(dir, 'ön yüz');
  s = json(sdlc(dir, 'design-status'));
  assert.deepEqual(s.frontendPaths, ['web/']);
  assert.equal(s.frontendCode, true);

  json(sdlc(dir, 'design-required'));
  assert.equal(json(sdlc(dir, 'design-status')).cr.designApproval, 'Bekliyor');
  assert.equal(cr.number, '001ma');

  git(dir, 'checkout', '-b', 'brd/002-yeni-urun');
  const brdDoc = 'docs/analysis/brd/BRD-002-yeni-urun.md';
  write(dir, brdDoc, '# BRD-002 — Yeni Ürün\n\nDurum: Taslak\n');
  const b = json(sdlc(dir, 'design-status'));
  assert.deepEqual(b.cr, { kind: 'brd', number: '002', designApproval: null });
});

test('design-paths: CR branch\'inde kırpar, yazar; diğer ayarları korur', () => {
  const dir = project();
  json(sdlc(dir, 'new-cr', '--title', 'Yollar'));
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const before = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  before.deploy = { host: 'example.com', user: 'deploy', service: 'web', port: 8080 };
  before.extra = { korunur: true };
  fs.writeFileSync(cfgPath, JSON.stringify(before, null, 2) + '\n');

  assert.deepEqual(json(sdlc(dir, 'design-paths', '--set', ' web/ , app/ui/ ')), {
    frontendPaths: ['web/', 'app/ui/'],
  });
  const raw = read(dir, '.sdlc/config.json');
  const after = JSON.parse(raw);
  assert.deepEqual(after.frontendPaths, ['web/', 'app/ui/']);
  assert.equal(after.name, before.name);
  assert.deepEqual(after.deploy, before.deploy);
  assert.deepEqual(after.extra, before.extra);
  assert.equal(raw, JSON.stringify(after, null, 2) + '\n');
});

test('design-paths: boş liste, geçersiz yol ve main branch hataları', () => {
  const dir = project();
  assert.equal(sdlc(dir, 'design-paths', '--set', 'web/').status, 1);

  json(sdlc(dir, 'new-cr', '--title', 'Yol Deneme'));
  assert.deepEqual(json(sdlc(dir, 'design-paths', '--set', '')).frontendPaths, []);
  assert.deepEqual(json(sdlc(dir, 'design-paths', '--set', ' , ')).frontendPaths, []);

  const r = sdlc(dir, 'design-paths', '--set', 'web');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /frontendPaths/);
  assert.equal(JSON.parse(read(dir, '.sdlc/config.json')).frontendPaths.length, 0);
});

test('design-required: CR satırını Bekliyor yapar; tekrarı kabul eder; onaylıya hata', () => {
  const dir = project();
  const cr = json(sdlc(dir, 'new-cr', '--title', 'Ekran'));
  assert.deepEqual(json(sdlc(dir, 'design-required')), { number: '001ma', designApproval: 'Bekliyor' });
  assert.match(read(dir, cr.docPath), /^Tasarım onayı: Bekliyor$/m);

  assert.deepEqual(json(sdlc(dir, 'design-required')), { number: '001ma', designApproval: 'Bekliyor' });
  assert.deepEqual(json(sdlc(dir, 'design-approve')).approved, ['cr']);

  const r = sdlc(dir, 'design-required');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Bu CR'ın örnek sayfası zaten onaylı\./);
});

test('design-required: iş yokken ve BRD branch\'inde hata', () => {
  const dir = project();
  let r = sdlc(dir, 'design-required');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa onayı yalnız bir CR'da istenebilir\./);

  json(sdlc(dir, 'new-brd', '--title', 'Yeni Ürün'));
  r = sdlc(dir, 'design-required');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa onayı yalnız bir CR'da istenebilir\./);
});

test('design-approve: önce tasarımı, sonra CR satırını onaylar; bekleyen yokken hata', () => {
  const dir = project();
  write(dir, 'docs/design/tasarim.md', DESIGN_DRAFT);

  const design = json(sdlc(dir, 'design-approve'));
  assert.deepEqual(design.approved, ['design']);
  assert.equal(design.approver, 'Test Kullanici');
  assert.match(design.date, /^\d{4}-\d{2}-\d{2}$/);
  const md = read(dir, 'docs/design/tasarim.md');
  assert.match(md, /^Durum: Onaylandı$/m);
  assert.match(md, /^Onaylayan: Test Kullanici$/m);
  assert.match(md, /^Tarih: \d{4}-\d{2}-\d{2}$/m);

  commitAll(dir, 'onaylı tasarım');
  const cr = json(sdlc(dir, 'new-cr', '--title', 'Yeni Ekran'));
  json(sdlc(dir, 'design-required'));
  const line = json(sdlc(dir, 'design-approve'));
  assert.deepEqual(line.approved, ['cr']);
  assert.match(read(dir, cr.docPath), /^Tasarım onayı: Onaylandı$/m);

  const r = sdlc(dir, 'design-approve');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Onay bekleyen bir tasarım yok\./);
});

test('design-approve: git user.name yoksa approve mesajıyla hata, dosya değişmez', () => {
  const dir = project();
  write(dir, 'docs/design/tasarim.md', DESIGN_DRAFT);
  git(dir, 'config', 'user.name', '');
  const r = sdlc(dir, 'design-approve');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /git user\.name ayarlı değil\. Önce: git config user\.name "Adınız"/);
  assert.match(read(dir, 'docs/design/tasarim.md'), /^Durum: Taslak$/m);
});

test('design-reopen: Taslak yapar, onay satırlarını siler, CR satırına dokunmaz', () => {
  const dir = project();
  write(dir, 'docs/design/tasarim.md', DESIGN_DRAFT);
  json(sdlc(dir, 'design-approve'));
  commitAll(dir, 'onaylı tasarım');

  const cr = json(sdlc(dir, 'new-cr', '--title', 'Ekran'));
  json(sdlc(dir, 'design-required'));
  assert.deepEqual(json(sdlc(dir, 'design-approve')).approved, ['cr']);

  assert.deepEqual(json(sdlc(dir, 'design-reopen')), { status: 'Taslak' });
  const md = read(dir, 'docs/design/tasarim.md');
  assert.match(md, /^Durum: Taslak$/m);
  assert.match(md, /^Kaynak: Yeni tasarım$/m);
  assert.doesNotMatch(md, /^Onaylayan:/m);
  assert.doesNotMatch(md, /^Tarih:/m);
  assert.match(read(dir, cr.docPath), /^Tasarım onayı: Onaylandı$/m);
});

test('design-reopen: dosya yoksa veya şablonsa hata', () => {
  const dir = project();
  let r = sdlc(dir, 'design-reopen');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Yeniden açılacak bir tasarım yok\./);

  write(dir, 'docs/design/tasarim.md', `# Tasarım\n\n${DESIGN_TEMPLATE_SENTENCE}\n`);
  r = sdlc(dir, 'design-reopen');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Yeniden açılacak bir tasarım yok\./);
});

test('design-rule: kuralı tarih ve kişiyle ekler; eksik bayrakta hata', () => {
  const dir = project();
  const r = json(sdlc(dir, 'design-rule', '--context', 'Form düğmeleri', '--rule', 'Birincil düğme sağ altta.'));
  assert.equal(r.path, 'docs/design/kurallar.md');
  assert.equal(r.who, 'Test Kullanici');
  assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);

  let md = read(dir, 'docs/design/kurallar.md');
  assert.ok(md.includes('### '));
  assert.ok(md.includes('Form düğmeleri'));
  assert.ok(md.includes('- Kim: Test Kullanici'));
  assert.ok(md.includes('- Kural: Birincil düğme sağ altta.'));

  json(sdlc(dir, 'design-rule', '--context', 'Tarih biçimi', '--rule', 'Tablolarda tarih GG.AA.YYYY gösterilir.'));
  md = read(dir, 'docs/design/kurallar.md');
  assert.ok(md.includes('GG.AA.YYYY'));

  assert.equal(sdlc(dir, 'design-rule', '--rule', 'x').status, 1);
  assert.equal(sdlc(dir, 'design-rule', '--context', 'x').status, 1);
});

test('design-open: SDLC_OPEN sahtesine mutlak yolu verir, opened true', { skip: posixSkip }, () => {
  const dir = project();
  const { script, out } = fakeOpener(dir);
  const rel = 'docs/design/ornekler/a.html';
  write(dir, rel, '<h1>a</h1>\n');
  const env = { SDLC_OPEN: script, SDLC_OPEN_ARG: out };

  const r = sdlcEnv(dir, env, 'design-open', rel);
  assert.equal(r.status, 0, r.stderr);
  const result = JSON.parse(r.stdout);
  assert.equal(result.opened, true);
  assert.ok(path.isAbsolute(result.path));
  assert.equal(fs.realpathSync(result.path), fs.realpathSync(path.join(dir, rel)));
  assert.equal(fs.readFileSync(out, 'utf8'), result.path);

  const abs = path.join(dir, rel);
  const r2 = sdlcEnv(dir, env, 'design-open', abs);
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(JSON.parse(r2.stdout).opened, true);
  assert.equal(fs.readFileSync(out, 'utf8'), JSON.parse(r2.stdout).path);
});

test('design-open: açıcı başarısızsa çıkış 0, opened false', { skip: posixSkip }, () => {
  const dir = project();
  write(dir, 'docs/design/ornekler/a.html', '<h1>a</h1>\n');
  const r = sdlcEnv(dir, { SDLC_OPEN: 'false' }, 'design-open', 'docs/design/ornekler/a.html');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).opened, false);
});

test('design-open: örnekler dışındaki ve olmayan dosya hata verir', () => {
  const dir = project();
  write(dir, 'docs/design/x.html', '<h1>x</h1>\n');

  let r = sdlc(dir, 'design-open', 'docs/design/x.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa docs\/design\/ornekler\/ altında olmalı\./);

  r = sdlc(dir, 'design-open', '../../etc/x.html');
  assert.equal(r.status, 1);

  r = sdlc(dir, 'design-open', 'docs/design/ornekler/yok.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^Örnek sayfa bulunamadı: /m);
});

test('design-open: dışarıyı gösteren sembolik link hata verir', () => {
  const dir = project();
  write(dir, 'docs/design/disari.html', '<h1>d</h1>\n');
  const linkDir = path.join(dir, 'docs/design/ornekler');
  fs.mkdirSync(linkDir, { recursive: true });
  fs.symlinkSync(path.join(dir, 'docs/design/disari.html'), path.join(linkDir, 'link.html'));

  const r = sdlc(dir, 'design-open', 'docs/design/ornekler/link.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa docs\/design\/ornekler\/ altında olmalı\./);
});

test('design-open: .html olmayan dosya hata verir', () => {
  const dir = project();
  write(dir, 'docs/design/ornekler/a.txt', 'deneme\n');
  const r = sdlc(dir, 'design-open', 'docs/design/ornekler/a.txt');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /html/);
});

test('design-open: ornekler-x önek komşusu dışarı sayılır, büyük harf .HTML kabul edilir', () => {
  const dir = project();
  write(dir, 'docs/design/ornekler/a.html', '<h1>a</h1>\n');
  write(dir, 'docs/design/ornekler-x/a.html', '<h1>x</h1>\n');

  let r = sdlc(dir, 'design-open', 'docs/design/ornekler-x/a.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa docs\/design\/ornekler\/ altında olmalı\./);

  write(dir, 'docs/design/ornekler/BUYUK.HTML', '<h1>b</h1>\n');
  r = sdlcEnv(dir, { SDLC_OPEN: 'false' }, 'design-open', 'docs/design/ornekler/BUYUK.HTML');
  assert.equal(r.status, 0, r.stderr);
  const result = JSON.parse(r.stdout);
  assert.equal(result.opened, false);
  assert.equal(path.basename(result.path), 'BUYUK.HTML');
});

test('design-open: dizin adı .html ve .txt hedefli sembolik link reddedilir', () => {
  const dir = project();
  fs.mkdirSync(path.join(dir, 'docs/design/ornekler/dizin.html'), { recursive: true });
  let r = sdlcEnv(dir, { SDLC_OPEN: 'false' }, 'design-open', 'docs/design/ornekler/dizin.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa bir dosya olmalı: /);

  write(dir, 'docs/design/ornekler/hedef.txt', 'deneme\n');
  fs.symlinkSync(path.join(dir, 'docs/design/ornekler/hedef.txt'), path.join(dir, 'docs/design/ornekler/link.html'));
  r = sdlcEnv(dir, { SDLC_OPEN: 'false' }, 'design-open', 'docs/design/ornekler/link.html');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Örnek sayfa \.html uzantılı olmalı\./);
});

test('design-init: eksik tasarım dosyalarını şablondan oluşturur; ikinci çalıştırmada created []', () => {
  const dir = projectWithoutDesign();

  assert.deepEqual(json(sdlc(dir, 'design-init')), {
    created: ['docs/design/tasarim.md', 'docs/design/kurallar.md', 'docs/design/ornekler/.gitkeep'],
  });
  const tpl = (rel) => fs.readFileSync(path.join(TPL, ...rel.split('/')), 'utf8');
  assert.equal(read(dir, 'docs/design/tasarim.md'), tpl('docs/design/tasarim.md'));
  assert.equal(read(dir, 'docs/design/kurallar.md'), tpl('docs/design/kurallar.md'));
  assert.equal(read(dir, 'docs/design/ornekler/.gitkeep'), '');

  assert.deepEqual(json(sdlc(dir, 'design-init')), { created: [] });
});

test("design-init: var olan tasarim.md'yi değiştirmez", () => {
  const dir = projectWithoutDesign();
  const custom = '# Özel Tasarım\n\nDurum: Taslak\n';
  write(dir, 'docs/design/tasarim.md', custom);

  assert.deepEqual(json(sdlc(dir, 'design-init')).created, ['docs/design/kurallar.md', 'docs/design/ornekler/.gitkeep']);
  assert.equal(read(dir, 'docs/design/tasarim.md'), custom);
});

test("design-init: CR/BRD branch'i yokken (main) çıkış 1, dosya yazmaz", () => {
  const dir = makeTempRepo();
  const r = sdlc(dir, 'design-init');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Tasarım dosyaları yalnız bir CR, BRD veya BF branch'inde oluşturulabilir\./);
  assert.equal(fs.existsSync(path.join(dir, 'docs', 'design')), false);
});

test('status: design alanı içerir', () => {
  const dir = project();
  assert.deepEqual(json(sdlc(dir, 'status')).design, { exists: false, source: null, status: null, from: null });
  write(dir, 'docs/design/tasarim.md', DESIGN_DRAFT);
  assert.deepEqual(json(sdlc(dir, 'status')).design, {
    exists: true,
    source: 'Yeni tasarım',
    status: 'Taslak',
    from: 'worktree',
  });
});
