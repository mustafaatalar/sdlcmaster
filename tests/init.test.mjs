import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initProject } from '../lib/init.mjs';
import { makeTempRepo, git } from './helpers.mjs';
import { loadConfig } from '../lib/config.mjs';
import { readStatus } from '../lib/analysis.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const sdlc = (cwd, ...args) => spawnSync('node', [BIN, ...args], { cwd, encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-init-'));

test('initProject: boş dizinde tüm şablonları oluşturur, ikinci çağrıda dokunmaz', () => {
  const root = tmp();
  const r1 = initProject(root, { name: 'Deneme "Proje"', domain: 'x.com', testCommand: 'npm test' });
  assert.ok(r1.created.includes('CLAUDE.md'));
  assert.ok(r1.created.includes('.sdlc/config.json'));
  assert.ok(r1.created.includes('docs/analysis/cr/_SABLON.md'));
  assert.ok(r1.created.includes('docs/analysis/baseline/03-is-kurallari.md'));
  assert.deepEqual(r1.skipped, []);
  const cfg = loadConfig(root);
  assert.equal(cfg.name, 'Deneme "Proje"');
  assert.equal(cfg.domain, 'x.com');
  assert.equal(cfg.testCommand, 'npm test');
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /# Deneme "Proje"/);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'ÖZEL');
  const r2 = initProject(root, { name: 'x', testCommand: 'npm test' });
  assert.deepEqual(r2.created, []);
  assert.ok(r2.skipped.includes('CLAUDE.md'));
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), 'ÖZEL');
});

test('initProject: domain yoksa config null, CLAUDE.md "henüz belirlenmedi"', () => {
  const root = tmp();
  initProject(root, { name: 'p', testCommand: 'npm test' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, '.sdlc/config.json'), 'utf8')).domain, null);
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /henüz belirlenmedi/);
});

test('CLI init: branch açar, CR-000 üretir, commit eder', () => {
  const root = makeTempRepo({ sdlc: false });
  const r = sdlc(root, 'init', '--name', 'Deneme', '--test-command', 'npm test');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.branch, 'cr/000-sdlc-kurulum');
  assert.ok(out.created.length > 5);
  assert.equal(git(root, 'branch', '--show-current').trim(), 'cr/000-sdlc-kurulum');
  assert.equal(git(root, 'log', '-1', '--format=%s').trim(), 'chore: SDLC kurulumu');
  assert.equal(git(root, 'status', '--porcelain').trim(), '');
  const cr = fs.readFileSync(path.join(root, 'docs/analysis/cr/CR-000-sdlc-kurulum.md'), 'utf8');
  assert.equal(readStatus(cr), 'Onaylandı');
  assert.match(cr, /^Onaylayan: Test Kullanici$/m);
  assert.match(cr, /^# CR-000 — SDLC kurulumu$/m);
  assert.match(fs.readFileSync(path.join(root, 'docs/analysis/INDEX.md'), 'utf8'), /\| CR-000 \| SDLC kurulumu \| Onaylandı \| \d{4}-\d\d-\d\d \|/);
});

test('CLI init: eksik argüman, kirli ağaç, tekrar init ve git dışı hata verir', () => {
  const root = makeTempRepo({ sdlc: false });
  let r = sdlc(root, 'init', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--name/);
  r = sdlc(root, 'init', '--name', 'x');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--test-command/);
  fs.writeFileSync(path.join(root, 'kirli.txt'), 'x');
  r = sdlc(root, 'init', '--name', 'x', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  fs.rmSync(path.join(root, 'kirli.txt'));
  assert.equal(sdlc(root, 'init', '--name', 'x', '--test-command', 'npm test').status, 0);
  git(root, 'checkout', 'main');
  r = sdlc(root, 'init', '--name', 'x', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  r = sdlc(tmp(), 'init', '--name', 'x', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /git deposu değil/);
  r = sdlc(root, 'bilinmeyen');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /init/);
});

const ATTR_LINES = ['docs/analysis/INDEX.md merge=union', 'docs/sdlc/lessons.md merge=union'];

test('initProject: .gitattributes oluşturur; varsa eksik satırları ekler, üzerine yazmaz', () => {
  const root = tmp();
  initProject(root, { name: 'p', testCommand: 'npm test' });
  const attrs = fs.readFileSync(path.join(root, '.gitattributes'), 'utf8').split('\n');
  for (const l of ATTR_LINES) assert.ok(attrs.includes(l), l);
  const r2 = tmp();
  fs.writeFileSync(path.join(r2, '.gitattributes'), `*.png binary\n${ATTR_LINES[0]}`);
  const res = initProject(r2, { name: 'p', testCommand: 'npm test' });
  assert.deepEqual(res.updated, ['.gitattributes']);
  assert.equal(fs.readFileSync(path.join(r2, '.gitattributes'), 'utf8'), `*.png binary\n${ATTR_LINES.join('\n')}\n`);
  const again = initProject(r2, { name: 'p', testCommand: 'npm test' });
  assert.deepEqual(again.updated, []);
  assert.ok(again.skipped.includes('.gitattributes'));
});

test('CLI init: master veya main dışı branch\'te reddeder, hiçbir şey oluşturmaz', () => {
  const m = makeTempRepo({ sdlc: false });
  git(m, 'branch', '-m', 'main', 'master');
  let r = sdlc(m, 'init', '--name', 'x', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Bu araç ana branch olarak 'main' bekler\. 'git branch -m master main' ile yeniden adlandırılabilir\./);
  assert.equal(fs.existsSync(path.join(m, '.sdlc')), false);
  assert.equal(git(m, 'branch', '--show-current').trim(), 'master');

  const f = makeTempRepo({ sdlc: false, branch: 'ozellik/x' });
  r = sdlc(f, 'init', '--name', 'x', '--test-command', 'npm test');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /main/);
  assert.equal(git(f, 'branch', '--list', 'cr/000-sdlc-kurulum').trim(), '');
  git(f, 'checkout', '-q', 'main');
  assert.equal(sdlc(f, 'init', '--name', 'x', '--test-command', 'npm test').status, 0);
});

test('initProject: .gitignore yoksa oluşturur; varsa eksik iki satırı ekler, tekrarda değişmez', () => {
  const GI = ['.sdlc/secrets.env', '.sdlc/*.override.yml'];
  const r1 = tmp();
  assert.ok(initProject(r1, { name: 'p', testCommand: 'npm test' }).created.includes('.gitignore'));
  const lines = fs.readFileSync(path.join(r1, '.gitignore'), 'utf8').split('\n');
  for (const l of GI) assert.ok(lines.includes(l), l);
  const r2 = tmp();
  fs.writeFileSync(path.join(r2, '.gitignore'), 'node_modules\n');
  const res = initProject(r2, { name: 'p', testCommand: 'npm test' });
  assert.ok(res.updated.includes('.gitignore'));
  const body = fs.readFileSync(path.join(r2, '.gitignore'), 'utf8');
  assert.equal(body, `node_modules\n${GI.join('\n')}\n`);
  const again = initProject(r2, { name: 'p', testCommand: 'npm test' });
  assert.ok(!again.updated.includes('.gitignore'));
  assert.equal(fs.readFileSync(path.join(r2, '.gitignore'), 'utf8'), body);
});
