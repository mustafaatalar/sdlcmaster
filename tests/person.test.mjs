import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';
import { upsertIndexRow } from '../lib/analysis.mjs';
import {
  INVALID_CODE_MSG, codeOwners, codeTakenMsg, isValidCode, noCodeMsg, suggestCode,
} from '../lib/person.mjs';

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

const USER_NAME_MSG = 'git user.name ayarlı değil. Önce: git config user.name "Adınız"';

// fn çalışırken yapılan gerçek git süreçlerini GIT_TRACE ile sayar.
function countGitCalls(fn) {
  const trace = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-trace-')), 'trace.log');
  const previous = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  try {
    fn();
  } finally {
    if (previous === undefined) delete process.env.GIT_TRACE;
    else process.env.GIT_TRACE = previous;
  }
  let text = '';
  try {
    text = fs.readFileSync(trace, 'utf8');
  } catch {
    return 0;
  }
  return text.split(/\r?\n/).filter((line) => line.includes('trace: built-in: git ')).length;
}

// Reddedilen new-* çağrısı dal, dosya ve çalışma ağacı bırakmamalı.
function assertRefusedOnBranch(dir, cmd, expectedMsg) {
  const r = sdlc(dir, cmd, '--title', 'Deneme');
  assert.equal(r.status, 1, `${cmd}: ${r.stdout}`);
  assert.equal(r.stderr.trim(), expectedMsg, cmd);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'ozellik/x', cmd);
  assert.equal(git(dir, 'branch', '--list', 'cr/*', 'brd/*', 'bf/*').trim(), '', cmd);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '', cmd);
}

// Baseline doldurulmuş, iş açılabilen proje; user.name varsayılanı Mustafa Atalar.
function project({ name = 'Mustafa Atalar' } = {}) {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'user.name', name);
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  commitAll(dir, 'şablonlar');
  return dir;
}

test('suggestCode: Türkçe adlardan iki harfli kod', () => {
  assert.equal(suggestCode('Mustafa Atalar'), 'ma');
  assert.equal(suggestCode('Şükrü Özçelik'), 'so');
  assert.equal(suggestCode('Tuğrul'), 'tu');
  assert.equal(suggestCode('Ali Veli Can'), 'ac');
  assert.equal(suggestCode(''), null);
});

test('isValidCode: 2–4 küçük harf', () => {
  for (const code of ['ma', 'mat', 'abcd']) assert.equal(isValidCode(code), true, code);
  for (const code of ['M1', 'm', 'abcde', 'MA', '', null, undefined]) assert.equal(isValidCode(code), false, String(code));
});

test('codeOwners: çalışma ağacı, yerel ve uzak dalları tarar', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'cr/014-yerel');
  write(dir, 'docs/analysis/cr/CR-014-yerel.md', '# CR-014\n\nDurum: Taslak\nAçan: Yerel Kisi (yk)\n');
  commitAll(dir, 'yerel dal');
  git(dir, 'checkout', '-q', 'main');

  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-u', 'origin', 'main');
  git(dir, 'checkout', '-q', '-b', 'cr/015-uzak');
  write(dir, 'docs/analysis/cr/CR-015-uzak.md', '# CR-015\n\nDurum: Taslak\nAçan: Uzak Kisi (uk)\n');
  commitAll(dir, 'uzak dal');
  git(dir, 'push', 'origin', 'cr/015-uzak');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'branch', '-D', 'cr/015-uzak');
  write(dir, 'docs/analysis/cr/CR-013-calisma.md', '# CR-013\n\nDurum: Taslak\nAçan: Calisma Kisi (ck)\n');

  const owners = codeOwners(dir);
  assert.ok(owners.get('ck')?.has('Calisma Kisi'), 'çalışma ağacı taranmalı');
  assert.ok(owners.get('yk')?.has('Yerel Kisi'), 'yerel dal taranmalı');
  assert.ok(owners.get('uk')?.has('Uzak Kisi'), 'uzak dal taranmalı');
});

test('codeOwners: çok sayıda dalda sınırlı git çağrısı kullanır; uzak dalı da tarar', () => {
  const dir = project();
  // Otuz yerel dal, her birinde tek doküman; sahiplik taraması tek geçişte yapılmalı.
  const codes = [];
  for (let i = 0; i < 30; i += 1) {
    const code = String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26));
    codes.push(code);
    const branch = `cr/${100 + i}-dal`;
    git(dir, 'checkout', '-q', '-b', branch, 'main');
    write(dir, `docs/analysis/cr/CR-${100 + i}-dal.md`, `# CR-${100 + i} — Dal\n\nDurum: Taslak\nAçan: Kisi ${code} (${code})\n`);
    commitAll(dir, `dal ${i}`);
  }
  git(dir, 'checkout', '-q', 'main');

  // Son dal yalnız uzakta kalsın: yerel dal ve uzak izi yok, iz origin'den gelmeli.
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  const remoteBranch = `cr/${100 + 29}-dal`;
  git(dir, 'push', '-q', 'origin', remoteBranch);
  git(dir, 'branch', '-D', remoteBranch);

  let owners;
  const calls = countGitCalls(() => {
    owners = codeOwners(dir);
  });
  for (let i = 0; i < 29; i += 1) {
    assert.ok(owners.get(codes[i])?.has(`Kisi ${codes[i]}`), `yerel dal taranmalı: ${codes[i]}`);
  }
  assert.ok(owners.get(codes[29])?.has(`Kisi ${codes[29]}`), 'uzak dal taranmalı');
  assert.ok(calls <= 3, `git çağrısı sayısı sınırlı olmalı, ${calls} çağrı yaptı`);
});

test('kod: değersiz çıktı mevcut ve önerilen kodu verir', () => {
  const dir = project();
  assert.deepEqual(json(sdlc(dir, 'kod')), { code: null, suggested: 'ma', name: 'Mustafa Atalar' });

  json(sdlc(dir, 'kod', '--set', 'mat'));
  assert.deepEqual(json(sdlc(dir, 'kod')), { code: 'mat', suggested: 'ma', name: 'Mustafa Atalar' });
});

test('kod --set: biçim hatası birebir mesaj', () => {
  const dir = project();
  for (const bad of ['M1', 'm', 'abcde', 'MA']) {
    const r = sdlc(dir, 'kod', '--set', bad);
    assert.equal(r.status, 1, bad);
    assert.equal(r.stderr.trim(), 'Kişi kodu 2–4 küçük harften oluşmalı (ör. ma).');
  }
});

test('kod --set: başka adla kullanılan kod reddedilir, aynı adla serbest', () => {
  const dir = project();
  write(dir, 'docs/analysis/cr/CR-015-eski.md', '# CR-015 — Eski\n\nDurum: Onaylandı\nAçan: Tuğrul Bey (tb)\n');
  commitAll(dir, 'eski iş');

  const r = sdlc(dir, 'kod', '--set', 'tb');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), codeTakenMsg('tb', 'Tuğrul Bey'));

  git(dir, 'config', 'user.name', 'Tuğrul Bey');
  assert.deepEqual(json(sdlc(dir, 'kod', '--set', 'tb')), { code: 'tb', name: 'Tuğrul Bey' });
});

test('new-cr: kod ayarlı değilken birebir hata; dal ve dosya bırakmaz', () => {
  const dir = project();
  git(dir, 'checkout', '-q', '-b', 'ozellik/x');
  const r = sdlc(dir, 'new-cr', '--title', 'X');

  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `${noCodeMsg('ma')}\n`);
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'ozellik/x');
  assert.equal(git(dir, 'branch', '--list', 'cr/*').trim(), '');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
  assert.equal(fs.existsSync(path.join(dir, 'docs', 'analysis', 'cr', 'CR-001ma-x.md')), false);
});

test('new-cr: öneri üretilemeyen adda mesajda <kod> yer tutucusu görünür', () => {
  const dir = project({ name: 'X' });
  const r = sdlc(dir, 'new-cr', '--title', 'X');

  assert.equal(r.status, 1);
  assert.equal(r.stderr, `${noCodeMsg('<kod>')}\n`);
  assert.doesNotMatch(r.stderr, /null/);
});

test('new-cr: sahiplik taramasından önce fetch eder; başlangıç dalında kalır', () => {
  const dir = project();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', '-u', 'origin', 'main');

  // Doküman yalnız uzak dalda; klon onu henüz fetch etmemiş.
  git(dir, 'checkout', '-q', '-b', 'cr/020-eski');
  write(dir, 'docs/analysis/cr/CR-020-eski.md', '# CR-020 — Eski\n\nDurum: Onaylandı\nAçan: Tuğrul Bey (tb)\n');
  commitAll(dir, 'eski iş');
  git(dir, 'push', '-q', 'origin', 'cr/020-eski');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'branch', '-D', 'cr/020-eski');
  git(dir, 'update-ref', '-d', 'refs/remotes/origin/cr/020-eski');
  git(dir, 'config', 'sdlc.kod', 'tb');
  git(dir, 'checkout', '-q', '-b', 'ozellik/x');

  const r = sdlc(dir, 'new-cr', '--title', 'Yeni');
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), codeTakenMsg('tb', 'Tuğrul Bey'));
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'ozellik/x');
  assert.equal(git(dir, 'branch', '--list', 'cr/*').trim(), '');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
  assert.equal(fs.existsSync(path.join(dir, 'docs', 'analysis', 'cr', 'CR-001tb-yeni.md')), false);
});

test('new-*: user.name yokken reddeder ve dalı değiştirmez', () => {
  const dir = project();
  git(dir, 'config', 'user.name', '');
  git(dir, 'checkout', '-q', '-b', 'ozellik/x');
  for (const cmd of ['new-cr', 'new-bf', 'new-brd']) assertRefusedOnBranch(dir, cmd, USER_NAME_MSG);
});

test('new-*: başka kişinin koduyla reddeder ve dalı değiştirmez', () => {
  const dir = project();
  write(dir, 'docs/analysis/cr/CR-015-eski.md', '# CR-015 — Eski\n\nDurum: Onaylandı\nAçan: Tuğrul Bey (tb)\n');
  commitAll(dir, 'eski iş');
  git(dir, 'config', 'sdlc.kod', 'tb');
  git(dir, 'checkout', '-q', '-b', 'ozellik/x');
  for (const cmd of ['new-cr', 'new-bf', 'new-brd']) {
    assertRefusedOnBranch(dir, cmd, codeTakenMsg('tb', 'Tuğrul Bey'));
  }
});

test('new-*: elle bozulmuş sdlc.kod değerini reddeder ve dalı değiştirmez', () => {
  const dir = project();
  git(dir, 'config', 'sdlc.kod', 'M1');
  git(dir, 'checkout', '-q', '-b', 'ozellik/x');
  for (const cmd of ['new-cr', 'new-bf', 'new-brd']) assertRefusedOnBranch(dir, cmd, INVALID_CODE_MSG);
});

test('new-cr: kişi kodlu kimlik, dal, doküman, Açan satırı ve INDEX', () => {
  const dir = project();
  git(dir, 'config', 'sdlc.kod', 'ma');

  const r = json(sdlc(dir, 'new-cr', '--title', 'Sipariş İndirimi'));
  assert.deepEqual(r, {
    kind: 'cr',
    number: '001ma',
    branch: 'cr/001ma-siparis-indirimi',
    docPath: 'docs/analysis/cr/CR-001ma-siparis-indirimi.md',
  });
  const doc = read(dir, r.docPath);
  assert.match(doc, /^# CR-001ma — Sipariş İndirimi$/m);
  assert.match(doc, /^Durum: Taslak\nAçan: Mustafa Atalar \(ma\)$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /^\| CR-001ma \| Sipariş İndirimi \| Taslak \| \d{4}-\d{2}-\d{2} \|/m);
});

test('new-cr: şablondaki Açan satırı doldurulur, ikinci satır eklenmez', () => {
  const dir = project();
  const tplRel = 'docs/analysis/cr/_SABLON.md';
  // Eski proje şablonu benzetimi: yer tutucu yok, Açan satırı eski değerle duruyor.
  const old = read(dir, tplRel)
    .replace(/^Açan: \{\{ACAN\}\}\n/m, '')
    .replace(/^Durum: Taslak$/m, 'Durum: Taslak\nAçan: (eski)');
  write(dir, tplRel, old);
  commitAll(dir, 'şablon');
  git(dir, 'config', 'sdlc.kod', 'ma');

  const r = json(sdlc(dir, 'new-cr', '--title', 'Deneme'));
  const doc = read(dir, r.docPath);
  assert.equal(doc.match(/^Açan:/gm)?.length, 1);
  assert.match(doc, /^Durum: Taslak\nAçan: Mustafa Atalar \(ma\)$/m);
  assert.doesNotMatch(doc, /\(eski\)/);
});

test('new-bf: kişi kodlu kimlik, Açan satırı ve INDEX', () => {
  const dir = project();
  git(dir, 'config', 'sdlc.kod', 'tu');

  const r = json(sdlc(dir, 'new-bf', '--title', 'Toplam Hatası'));
  assert.deepEqual(r, {
    kind: 'bf',
    number: '001tu',
    branch: 'bf/001tu-toplam-hatasi',
    docPath: 'docs/analysis/bf/BF-001tu-toplam-hatasi.md',
  });
  assert.match(read(dir, r.docPath), /^# BF-001tu — Toplam Hatası$/m);
  assert.match(read(dir, r.docPath), /^Durum: Taslak\nAçan: Mustafa Atalar \(tu\)$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /^\| BF-001tu \| Toplam Hatası \| Taslak \| \d{4}-\d{2}-\d{2} \|/m);
});

test('new-brd: kişi kodlu kimlik, Açan satırı ve INDEX', () => {
  const dir = project();
  git(dir, 'config', 'sdlc.kod', 'ma');

  const r = json(sdlc(dir, 'new-brd', '--title', 'Yeni Ürün'));
  assert.deepEqual(r, {
    kind: 'brd',
    number: '001ma',
    branch: 'brd/001ma-yeni-urun',
    docPath: 'docs/analysis/brd/BRD-001ma-yeni-urun.md',
  });
  assert.match(read(dir, r.docPath), /^# BRD-001ma — Yeni Ürün$/m);
  assert.match(read(dir, r.docPath), /^Durum: Taslak\nAçan: Mustafa Atalar \(ma\)$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /^\| BRD-001ma \| Yeni Ürün \| Taslak \| \d{4}-\d{2}-\d{2} \|/m);
});

// --- Review Focus 1: iki bağlantısız klon ---

function bareWithHistory() {
  const base = makeTempRepo();
  initProject(base, { name: 'deneme', testCommand: 'node -e ""' });
  write(base, 'docs/analysis/cr/CR-015-eski.md', '# CR-015 — Eski\n\nDurum: Onaylandı\n');
  commitAll(base, 'eski iş');
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(base, 'remote', 'add', 'origin', bare);
  git(base, 'push', '-u', 'origin', 'main');
  return bare;
}

function clone(bare, name, code) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-clone-'));
  git(parent, 'clone', bare, 'k');
  const dir = path.join(parent, 'k');
  git(dir, 'config', 'user.name', name);
  git(dir, 'config', 'user.email', 'x@example.com');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'sdlc.kod', code);
  return dir;
}

test('iki bağlantısız klon aynı sayıyı farklı kodla alır; ac-check ve birleştirme kimlikleri karışmaz', () => {
  const bare = bareWithHistory();
  const a = clone(bare, 'Ali Veli', 'ma');
  const b = clone(bare, 'Tuğrul Bey', 'tu');

  // İkisi de fetch etmeden (birbirinin dalını görmeden) yeni CR açar.
  const crA = json(sdlc(a, 'new-cr', '--title', 'A İşi'));
  const crB = json(sdlc(b, 'new-cr', '--title', 'B İşi'));
  assert.equal(crA.number, '016ma');
  assert.equal(crB.number, '016tu');
  assert.equal(crA.branch, 'cr/016ma-a-isi');
  assert.equal(crB.branch, 'cr/016tu-b-isi');
  assert.match(read(a, crA.docPath), /^Açan: Ali Veli \(ma\)$/m);
  assert.match(read(b, crB.docPath), /^Açan: Tuğrul Bey \(tu\)$/m);
  assert.match(read(a, 'docs/analysis/INDEX.md'), /^\| CR-016ma \| A İşi \| Taslak \|/m);
  assert.match(read(b, 'docs/analysis/INDEX.md'), /^\| CR-016tu \| B İşi \| Taslak \|/m);

  // A: kendi kriteri, onay, commit ve birleştirme.
  write(a, crA.docPath, `${read(a, crA.docPath)}\n- AC-016ma-01: Given bir, When iki, Then üç.\n`);
  write(a, 'tests/a.test.mjs', "// AC-016ma-01\n");
  json(sdlc(a, 'approve'));
  commitAll(a, 'A işi');
  assert.equal(json(sdlc(a, 'merge')).merged, true);

  // B: kendi kriteri; ac-check yalnız B'nin kimliğini sayar.
  write(b, crB.docPath, `${read(b, crB.docPath)}\n- AC-016tu-01: Given bir, When iki, Then üç.\n`);
  write(b, 'tests/b.test.mjs', "// AC-016tu-01\n// AC-016ma-01 başka işin kriteri\n");
  assert.deepEqual(json(sdlc(b, 'ac-check')), { kind: 'cr', required: ['AC-016tu-01'], missing: [] });
  json(sdlc(b, 'approve'));
  commitAll(b, 'B işi');

  // A ana sürüme birleşti; B kendi dalını güncel main ile hizalayıp birleştirir.
  git(b, 'fetch', 'origin');
  const sync = spawnSync('git', ['merge', '--no-edit', 'origin/main'], { cwd: b, encoding: 'utf8' });
  if (sync.status !== 0) {
    const bRow = /^\| CR-016tu \| B İşi \| Onaylandı \| (\d{4}-\d{2}-\d{2}) \|/m.exec(read(b, 'docs/analysis/INDEX.md'));
    assert.ok(bRow, 'B INDEX satırı bulunmalı');
    const mainIndex = git(b, 'show', 'origin/main:docs/analysis/INDEX.md');
    write(b, 'docs/analysis/INDEX.md', upsertIndexRow(mainIndex, {
      nnn: crB.number, title: 'B İşi', status: 'Onaylandı', date: bRow[1],
    }));
    git(b, 'add', '-A');
    git(b, 'commit', '--no-edit');
  }
  assert.equal(json(sdlc(b, 'merge')).merged, true);

  // Ana sürümde iki iş de kendi dosyası ve kendi INDEX satırıyla durur.
  const files = git(b, 'ls-tree', '--name-only', 'main:docs/analysis/cr').trim().split('\n')
    .filter((f) => !f.startsWith('_')).sort();
  assert.deepEqual(files, ['CR-015-eski.md', 'CR-016ma-a-isi.md', 'CR-016tu-b-isi.md']);
  const index = git(b, 'show', 'main:docs/analysis/INDEX.md');
  assert.match(index, /^\| CR-016ma \| A İşi \| Onaylandı \|/m);
  assert.match(index, /^\| CR-016tu \| B İşi \| Onaylandı \|/m);
});
