import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git, runHook } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';
import {
  BASELINE_TEMPLATE_SENTENCE, LEGACY_BASELINE_TEMPLATE_SENTENCE, WORK_KINDS, baselineIsTemplate, crNumberFromBranch, findWorkDoc, hasBrd,
  nextCrNumber, readStatus, extractAcIds, upsertIndexRow, workItemFromBranch,
} from '../lib/analysis.mjs';
import { crState, approvalError, NO_CR_MSG } from '../lib/cr.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(HERE, '..', 'bin', 'sdlc.mjs');
const TEMPLATES = path.join(HERE, '..', 'templates', 'project');
const GUARD_EDIT = path.join(HERE, '..', 'hooks', 'guard-edit.mjs');
const GUARD_COMMIT = path.join(HERE, '..', 'hooks', 'guard-commit.mjs');
const SESSION_START = path.join(HERE, '..', 'hooks', 'session-start.mjs');

const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });
const json = (r) => {
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const write = (dir, rel, text) => {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};

const NO_ANALYSIS = "Bu projede henüz iş analizi yok. Yeni proje ise önce BRD (sdlc new-brd), mevcut sistem ise önce mevcut durum analizi (baseline) yapılmalı.\n";
const HAS_ANALYSIS = "Bu projede zaten bir BRD veya CR var; yeni değişiklikler için 'sdlc new-cr' kullanın.\n";

// Şablonları kurulmuş, hiç analizi olmayan yeni proje.
function freshProject() {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'şablonlar');
  return dir;
}

function withOrigin(dir) {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bare-'));
  git(bare, 'init', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-u', 'origin', 'main');
  return bare;
}

function commitAll(dir, msg = 'x') {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', msg);
}

// --- lib ---

test('workItemFromBranch ve crNumberFromBranch', () => {
  assert.deepEqual(workItemFromBranch('cr/014-x'), { kind: 'cr', number: '014', prefix: 'CR' });
  assert.deepEqual(workItemFromBranch('brd/001-yeni'), { kind: 'brd', number: '001', prefix: 'BRD' });
  assert.equal(workItemFromBranch('main'), null);
  assert.equal(workItemFromBranch('brd/1-x'), null);
  assert.equal(workItemFromBranch('ozellik/brd/001-x'), null);
  assert.equal(crNumberFromBranch('brd/001-x'), null);
  assert.equal(crNumberFromBranch('cr/002-x'), '002');
  assert.deepEqual(WORK_KINDS.brd, { kind: 'brd', prefix: 'BRD', dir: 'docs/analysis/brd', branch: 'brd' });
});

test('findWorkDoc, nextCrNumber ve hasBrd her iki türü sayar', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-brd-'));
  assert.equal(findWorkDoc(root, 'brd', '001'), null);
  assert.equal(nextCrNumber(root, []), '001');
  assert.equal(hasBrd(root, []), false);
  write(root, 'docs/analysis/brd/_SABLON.md', 'x');
  assert.equal(hasBrd(root, []), false);
  write(root, 'docs/analysis/brd/BRD-001-ilk.md', 'Durum: Taslak\n');
  assert.equal(findWorkDoc(root, 'brd', '001'), path.join(root, 'docs', 'analysis', 'brd', 'BRD-001-ilk.md'));
  assert.equal(findWorkDoc(root, 'cr', '001'), null);
  assert.equal(hasBrd(root, []), true);
  assert.equal(nextCrNumber(root, []), '002');
  assert.equal(nextCrNumber(root, ['brd/005-x']), '006');
  assert.equal(hasBrd(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-brd-')), ['brd/003-z']), true);
});

test('baselineIsTemplate: şablon cümlesi her dosyada varsa true', () => {
  for (const f of fs.readdirSync(path.join(TEMPLATES, 'docs', 'analysis', 'baseline'))) {
    assert.ok(read(path.join(TEMPLATES, 'docs', 'analysis', 'baseline'), f).includes(BASELINE_TEMPLATE_SENTENCE), f);
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bl-'));
  assert.equal(baselineIsTemplate(root), true);
  initProject(root, { name: 'p', testCommand: 'npm test' });
  assert.equal(baselineIsTemplate(root), true);
  write(root, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nSipariş sistemi.\n');
  assert.equal(baselineIsTemplate(root), false);
});

test('baseline şablon cümlesi BRD\'den bağımsız; eski cümle de şablon sayılır', () => {
  assert.equal(BASELINE_TEMPLATE_SENTENCE, 'Bu dosya henüz doldurulmadı; ilk iş analizinden (BRD) ya da mevcut koddan doldurulur.');
  assert.equal(LEGACY_BASELINE_TEMPLATE_SENTENCE, 'İlk analiz (CR-001) sırasında doldurulur.');
  for (const f of fs.readdirSync(path.join(TEMPLATES, 'docs', 'analysis', 'baseline'))) {
    assert.doesNotMatch(read(path.join(TEMPLATES, 'docs', 'analysis', 'baseline'), f), /CR-001/, f);
  }
  // Bu değişiklikten önce kurulmuş projeler (eski cümle) hâlâ şablon sayılır; karışık durum da.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bl-'));
  write(root, 'docs/analysis/baseline/00-sistem-ozeti.md', `# Sistem Özeti\n\nSistem ne yapar? ${LEGACY_BASELINE_TEMPLATE_SENTENCE}\n`);
  write(root, 'docs/analysis/baseline/01-is-surecleri.md', `# İş Süreçleri\n\n${BASELINE_TEMPLATE_SENTENCE}\n`);
  assert.equal(baselineIsTemplate(root), true);
  write(root, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nSipariş sistemi.\n');
  assert.equal(baselineIsTemplate(root), false);
});

test('new-cr --baseline: şablon baseline\'lı projede baseline CR\'ı açılır; dolu baseline\'da reddedilir', () => {
  const dir = freshProject();
  assert.equal(sdlc(dir, 'new-cr', '--title', 'Deneme').stderr, NO_ANALYSIS);
  const out = json(sdlc(dir, 'new-cr', '--baseline'));
  assert.deepEqual(out, { kind: 'cr', number: '001ma', branch: 'cr/001ma-mevcut-sistem-analizi', docPath: 'docs/analysis/cr/CR-001ma-mevcut-sistem-analizi.md' });
  assert.match(read(dir, out.docPath), /^# CR-001ma — Mevcut sistem analizi$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /^\| CR-001ma \| Mevcut sistem analizi \| Taslak \|/m);

  const other = freshProject();
  const titled = json(sdlc(other, 'new-cr', '--baseline', '--title', 'Sistem dokümanı'));
  assert.equal(titled.branch, 'cr/001ma-sistem-dokumani');

  const filled = freshProject();
  write(filled, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nSipariş sistemi.\n');
  git(filled, 'commit', '-am', 'baseline');
  const r = sdlc(filled, 'new-cr', '--baseline');
  assert.equal(r.status, 1);
  assert.equal(r.stderr, "Mevcut durum analizi zaten var; normal 'sdlc new-cr' kullanın.\n");
  assert.equal(git(filled, 'branch', '--show-current').trim(), 'main');
});

test('proje şablonları: INDEX başlığı ve CLAUDE.md BRD/CR kuralı', () => {
  const index = read(TEMPLATES, 'docs/analysis/INDEX.md');
  assert.match(index, /^# İş Analizleri Dizini$/m);
  assert.ok(index.includes('BRD') && index.includes('CR'));
  assert.ok(read(TEMPLATES, 'CLAUDE.md').includes('İlk iş analizi BRD\'dir (sdlc:brd-analysis); sonraki değişiklikler CR\'dır (sdlc:cr-analysis).'));
});

test('upsertIndexRow: BRD öneki aynı tabloya yazılır', () => {
  const index = read(TEMPLATES, 'docs/analysis/INDEX.md');
  let out = upsertIndexRow(index, { nnn: '001', title: 'İlk', status: 'Taslak', date: '2026-01-01', prefix: 'BRD' });
  out = upsertIndexRow(out, { nnn: '002', title: 'Değişiklik', status: 'Taslak', date: '2026-01-02' });
  out = upsertIndexRow(out, { nnn: '001', title: 'İlk', status: 'Onaylandı', date: '2026-01-03', prefix: 'BRD' });
  assert.match(out, /^\| BRD-001 \| İlk \| Onaylandı \| 2026-01-03 \| \|$/m);
  assert.match(out, /^\| CR-002 \| Değişiklik \| Taslak \| 2026-01-02 \| \|$/m);
  assert.equal(out.match(/BRD-001/g).length, 1);
});

test('crState ve approvalError brd/ branch\'ini tanır', () => {
  const root = makeTempRepo({ branch: 'brd/001-ilk' });
  write(root, 'docs/analysis/brd/BRD-001-ilk.md', '# BRD\n\nDurum: Taslak\n');
  const s = crState(root);
  assert.deepEqual(s, {
    branch: 'brd/001-ilk', kind: 'brd', prefix: 'BRD', number: '001',
    docPath: path.join(root, 'docs', 'analysis', 'brd', 'BRD-001-ilk.md'), status: 'Taslak', userApproval: null,
  });
  assert.match(approvalError(s), /^BRD-001 analizi henüz onaylanmadı\./);
  commitAll(root);
  git(root, 'checkout', 'main');
  assert.equal(crState(root, { branch: 'brd/001-ilk', ref: 'refs/heads/brd/001-ilk' }).status, 'Taslak');
  assert.equal(NO_CR_MSG, 'Kod değişikliği için önce bir CR, hata düzeltmesi için BF (yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-bf / sdlc new-brd).');
});

test('BRD şablonu: 12 bölüm, yer tutucular, Durum: Taslak', () => {
  const md = read(TEMPLATES, 'docs/analysis/brd/_SABLON.md');
  assert.match(md, /^# BRD-\{\{NNN\}\} — \{\{BASLIK\}\}$/m);
  assert.equal(readStatus(md), 'Taslak');
  assert.deepEqual(extractAcIds(md), []);
  const headings = md.split('\n').filter((l) => /^## \d+\. /.test(l));
  assert.equal(headings.length, 12);
  for (const [i, h] of ['Amaç', 'Paydaşlar', 'Kapsam', 'İş süreçleri', 'Fonksiyonel gereksinimler',
    'Fonksiyonel olmayan', 'Veri ve entegrasyonlar', 'Kabul kriterleri', 'Kısıtlar', 'Riskler', 'Açık sorular', 'Durum bloğu'].entries()) {
    assert.ok(headings[i].startsWith(`## ${i + 1}. ${h}`), headings[i]);
  }
  assert.match(md, /AC-NNN-01: Given/);
});

// --- CLI ---

test('new-brd: boş SDLC projede brd/001ma, doküman ve INDEX BRD-001ma; ikinci new-brd reddedilir', () => {
  const dir = freshProject();
  const a = json(sdlc(dir, 'new-brd', '--title', 'Yelken Eğitim'));
  assert.deepEqual(a, { kind: 'brd', number: '001ma', branch: 'brd/001ma-yelken-egitim', docPath: 'docs/analysis/brd/BRD-001ma-yelken-egitim.md' });
  assert.equal(git(dir, 'branch', '--show-current').trim(), a.branch);
  const doc = read(dir, a.docPath);
  assert.match(doc, /^# BRD-001ma — Yelken Eğitim$/m);
  assert.match(doc, /^Durum: Taslak$/m);
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BRD-001ma \| Yelken Eğitim \| Taslak \| \d{4}-\d{2}-\d{2} \|/);
  commitAll(dir, 'brd');
  const again = sdlc(dir, 'new-brd', '--title', 'İkinci');
  assert.equal(again.status, 1);
  assert.equal(again.stderr, HAS_ANALYSIS);
  assert.equal(git(dir, 'branch', '--show-current').trim(), a.branch, 'reddedilince başlangıç branch\'ine dönülür');
});

test('new-brd: 000 dışında CR varsa reddedilir; yalnız CR-000 varken açılır', () => {
  const dir = freshProject();
  write(dir, 'docs/analysis/cr/CR-000-sdlc-kurulum.md', 'Durum: Onaylandı\n');
  commitAll(dir, 'kurulum');
  git(dir, 'branch', 'cr/000-sdlc-kurulum');
  assert.equal(json(sdlc(dir, 'new-brd', '--title', 'Ilk')).number, '001ma');
  const other = freshProject();
  git(other, 'branch', 'cr/002-eski');
  const r = sdlc(other, 'new-brd', '--title', 'Ilk');
  assert.equal(r.status, 1);
  assert.equal(r.stderr, HAS_ANALYSIS);
});

test('new-brd: projede BRD şablonu yoksa eklentinin şablonu kullanılır', () => {
  const dir = freshProject();
  fs.rmSync(path.join(dir, 'docs', 'analysis', 'brd'), { recursive: true });
  commitAll(dir, 'eski proje');
  const a = json(sdlc(dir, 'new-brd', '--title', 'Eski Proje'));
  assert.match(read(dir, a.docPath), /^# BRD-001ma — Eski Proje$/m);
});

test('new-cr: yeni projede (baseline şablon, BRD yok, CR yok) reddedilir', () => {
  const dir = freshProject();
  const r = sdlc(dir, 'new-cr', '--title', 'Abc');
  assert.equal(r.status, 1);
  assert.equal(r.stderr, NO_ANALYSIS);
});

test('new-cr: baseline doluysa açılır', () => {
  const dir = freshProject();
  write(dir, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nSipariş alır.\n');
  commitAll(dir, 'baseline');
  assert.equal(json(sdlc(dir, 'new-cr', '--title', 'Abc')).number, '001ma');
});

test('new-cr: BRD varken CR-002ma olur', () => {
  const dir = freshProject();
  json(sdlc(dir, 'new-brd', '--title', 'Ilk'));
  commitAll(dir, 'brd');
  git(dir, 'checkout', 'main');
  const r = json(sdlc(dir, 'new-cr', '--title', 'Degisiklik'));
  assert.deepEqual(r, { kind: 'cr', number: '002ma', branch: 'cr/002ma-degisiklik', docPath: 'docs/analysis/cr/CR-002ma-degisiklik.md' });
});

test('new-cr: uzak yalnız brd/003-z varken 004ma verir', () => {
  const dir = freshProject();
  withOrigin(dir);
  git(dir, 'checkout', '-b', 'brd/003-z');
  git(dir, 'push', 'origin', 'brd/003-z');
  git(dir, 'checkout', 'main');
  git(dir, 'branch', '-D', 'brd/003-z');
  assert.equal(json(sdlc(dir, 'new-cr', '--title', 'Yeni')).number, '004ma');
});

test('brd/ akışı: kapılar, approve, set-status, status, ac-check, merge', () => {
  const dir = freshProject();
  json(sdlc(dir, 'new-brd', '--title', 'Ilk'));
  const src = path.join(dir, 'src', 'a.js');

  const edit = runHook(GUARD_EDIT, { cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: src } });
  assert.equal(edit.code, 2);
  assert.match(edit.stderr, /BRD-001ma analizi henüz onaylanmadı/);

  write(dir, 'src/a.js', 'x\n');
  const commit = runHook(GUARD_COMMIT, { cwd: dir, tool_name: 'Bash', tool_input: { command: 'git add -A && git commit -m x' } });
  assert.equal(commit.code, 2);
  assert.match(commit.stderr, /BRD-001ma analizi henüz onaylanmadı/);
  fs.rmSync(path.join(dir, 'src'), { recursive: true });

  const start = runHook(SESSION_START, { cwd: dir, hook_event_name: 'SessionStart' });
  assert.match(start.stdout, /Aktif iş: BRD-001ma — durum: Taslak/);

  const ap = json(sdlc(dir, 'approve'));
  assert.equal(ap.kind, 'brd');
  assert.equal(ap.number, '001ma');
  assert.equal(ap.status, 'Onaylandı');
  assert.match(read(dir, 'docs/analysis/INDEX.md'), /\| BRD-001ma \| Ilk \| Onaylandı \|/);
  assert.equal(runHook(GUARD_EDIT, { cwd: dir, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: src } }).code, 0);

  assert.deepEqual(json(sdlc(dir, 'set-status', '--status', 'Geliştirmede')), { kind: 'brd', number: '001ma', status: 'Geliştirmede' });
  assert.deepEqual(json(sdlc(dir, 'status')).cr, {
    kind: 'brd', prefix: 'BRD', number: '001ma', docPath: 'docs/analysis/brd/BRD-001ma-ilk.md', status: 'Geliştirmede',
  });
  assert.equal(json(sdlc(dir, 'ac-check')).kind, 'brd');

  commitAll(dir, 'brd');
  const m = json(sdlc(dir, 'merge'));
  assert.equal(m.merged, true);
  assert.equal(m.kind, 'brd');
  assert.equal(m.number, '001ma');
  assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
  assert.match(git(dir, 'log', '-1', '--format=%s').trim(), /^Merge branch 'brd\/001ma-ilk' \(BRD-001ma\)$/);
});
