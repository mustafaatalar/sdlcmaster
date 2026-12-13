import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkAcCoverage } from '../lib/analysis.mjs';
import { makeTempRepo, git } from './helpers.mjs';
import { initProject } from '../lib/init.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });

function write(root, rel, content) {
  const p = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-ac-'));
}

test('checkAcCoverage: testte olmayan AC missing olur', () => {
  const root = tmp();
  write(root, 'cr.md', 'AC-014-01 ilk\nAC-014-02 ikinci\n');
  write(root, 'tests/a.test.js', '// AC-014-01\n');
  assert.deepEqual(checkAcCoverage(root, 'cr.md', ['tests']), {
    required: ['AC-014-01', 'AC-014-02'],
    missing: ['AC-014-02'],
  });
});

test('checkAcCoverage: node_modules içindeki eşleşme sayılmaz', () => {
  const root = tmp();
  write(root, 'cr.md', 'AC-014-01\n');
  write(root, 'tests/node_modules/x/a.js', 'AC-014-01');
  assert.deepEqual(checkAcCoverage(root, 'cr.md', ['tests']).missing, ['AC-014-01']);
});

test('checkAcCoverage: AC olmayan dokümanda required boş', () => {
  const root = tmp();
  write(root, 'cr.md', 'kriter yok\n');
  assert.deepEqual(checkAcCoverage(root, 'cr.md', ['tests']), { required: [], missing: [] });
});

test('checkAcCoverage: kişi kodlu kriter yalnız aynı kimlikle karşılanır (AC-016 ≠ AC-016ma)', () => {
  const root = tmp();
  write(root, 'cr.md', 'AC-016ma-01 ilk\nAC-016ma-02 ikinci\n');
  write(root, 'tests/a.test.js', '// AC-016ma-01\n// AC-016-02\n');
  assert.deepEqual(checkAcCoverage(root, 'cr.md', ['tests']), {
    required: ['AC-016ma-01', 'AC-016ma-02'],
    missing: ['AC-016ma-02'],
  });
});

test('checkAcCoverage: eski kimlik, kişi kodlu testle karşılanmaz', () => {
  const root = tmp();
  write(root, 'cr.md', 'AC-016-01\nAC-016-02\n');
  write(root, 'tests/a.test.js', '// AC-016ma-01\n// AC-016ma-02\n');
  assert.deepEqual(checkAcCoverage(root, 'cr.md', ['tests']).missing, ['AC-016-01', 'AC-016-02']);
});

test('checkAcCoverage: ikili dosya atlanır, dosya yolu doğrudan taranır, olmayan yol atlanır', () => {
  const root = tmp();
  write(root, 'cr.md', 'AC-014-01 AC-014-02\n');
  fs.mkdirSync(path.join(root, 'tests'));
  fs.writeFileSync(path.join(root, 'tests', 'x.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from('AC-014-01')]));
  write(root, 'tek.test.js', 'AC-014-02');
  const r = checkAcCoverage(root, 'cr.md', ['tests', 'yok', 'tek.test.js']);
  assert.deepEqual(r.missing, ['AC-014-01']);
});

function crProject(testBody) {
  const dir = makeTempRepo();
  initProject(dir, { name: 'deneme', testCommand: 'node -e ""' });
  git(dir, 'config', 'sdlc.kod', 'ma');
  // Mevcut sistem: baseline doldurulmuş, new-cr açılabilir.
  fs.writeFileSync(path.join(dir, 'docs', 'analysis', 'baseline', '00-sistem-ozeti.md'), '# Sistem Özeti\n\nMevcut sistem.\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'şablonlar');
  const r = sdlc(dir, 'new-cr', '--title', 'Deneme');
  assert.equal(r.status, 0, r.stderr);
  const { docPath, number } = JSON.parse(r.stdout);
  fs.appendFileSync(path.join(dir, docPath), `\nAC-${number}-01 bir\nAC-${number}-02 iki\n`);
  const cfgPath = path.join(dir, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  write(dir, 'tests/x.test.js', testBody(number));
  return { dir, number, testPaths: cfg.testPaths };
}

test('ac-check CLI: tüm AC testte varsa exit 0', () => {
  const { dir, number, testPaths } = crProject((n) => `// AC-${n}-01\n// AC-${n}-02\n`);
  assert.ok(testPaths.includes('tests'), 'varsayılan testPaths tests içermeli');
  const r = sdlc(dir, 'ac-check');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { kind: 'cr', required: [`AC-${number}-01`, `AC-${number}-02`], missing: [] });
});

test('ac-check CLI: eksik AC varsa exit 1 ve tam stderr', () => {
  const { dir, number } = crProject((n) => `// AC-${n}-01\n`);
  const r = sdlc(dir, 'ac-check');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `Testi olmayan kabul kriterleri: AC-${number}-02\n`);
});
