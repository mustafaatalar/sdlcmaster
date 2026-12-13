import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initProject, upgradeProject } from '../lib/init.mjs';
import { makeTempRepo, git } from './helpers.mjs';
import { loadConfig } from '../lib/config.mjs';
import { readStatus } from '../lib/analysis.mjs';
import { parseDesign, readDesignApproval } from '../lib/design.mjs';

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

test('CLI init: CR-000 içindeki {{ACAN}} kullanıcı adı ve koduyla dolar; kod yoksa satır kalkar', () => {
  const withCode = makeTempRepo({ sdlc: false });
  git(withCode, 'config', 'sdlc.kod', 'ma');
  let r = sdlc(withCode, 'init', '--name', 'Deneme', '--test-command', 'npm test');
  assert.equal(r.status, 0, r.stderr);
  let cr = fs.readFileSync(path.join(withCode, 'docs/analysis/cr/CR-000-sdlc-kurulum.md'), 'utf8');
  assert.doesNotMatch(cr, /\{\{ACAN\}\}/, 'CR-000 içinde yer tutucu kalmamalı');
  assert.match(cr, /^Açan: Test Kullanici \(ma\)$/m);

  const noCode = makeTempRepo({ sdlc: false });
  r = sdlc(noCode, 'init', '--name', 'Deneme', '--test-command', 'npm test');
  assert.equal(r.status, 0, r.stderr);
  cr = fs.readFileSync(path.join(noCode, 'docs/analysis/cr/CR-000-sdlc-kurulum.md'), 'utf8');
  assert.doesNotMatch(cr, /\{\{ACAN\}\}/, 'CR-000 içinde yer tutucu kalmamalı');
  assert.doesNotMatch(cr, /^Açan:/m, 'kod yokken Açan satırı kaldırılmalı');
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

const OLD_DEPLOY_LINE = '- Deploy yalnızca `sdlc` deploy akışıyla yapılır; elle ssh veya docker komutu çalıştırma. Deploy henüz kurulu değil: eski kural.';
const NEW_DEPLOY_PREFIX = '- Deploy yalnızca `sdlc deploy` ile yapılır (sdlc:deploy);';

// Plan 1 ile kurulmuş proje: eski .gitignore, eski CLAUDE.md deploy satırı, deploy bloğu olmayan config.
function plan1Project() {
  const root = makeTempRepo({ sdlc: false });
  initProject(root, { name: 'Deneme', testCommand: 'npm test' });
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n');
  const cfgPath = path.join(root, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  delete cfg.deploy;
  cfg.extra = 'korunmalı';
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
  const claude = path.join(root, 'CLAUDE.md');
  const lines = fs.readFileSync(claude, 'utf8').split('\n');
  const i = lines.findIndex((l) => l.startsWith('- Deploy yalnızca'));
  assert.ok(i >= 0, 'şablonda deploy satırı yok');
  lines[i] = OLD_DEPLOY_LINE;
  fs.writeFileSync(claude, lines.join('\n'));
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'plan 1 hali');
  git(root, 'checkout', '-b', 'cr/001-upgrade');
  return root;
}

test('CLI init --upgrade: gitignore satırları, CLAUDE.md deploy satırı ve deploy bloğu; idempotent', () => {
  const root = plan1Project();
  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.updated.sort(), ['.gitignore', '.sdlc/config.json', 'CLAUDE.md'].sort());

  const gi = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split('\n');
  for (const l of ['.sdlc/secrets.env', '.sdlc/*.override.yml']) assert.ok(gi.includes(l), l);

  const claude = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.match(claude, /^- Deploy yalnızca `sdlc deploy` ile yapılır/m);
  assert.ok(!claude.includes('Deploy henüz kurulu değil'), 'eski deploy satırı kaldırılmadı');
  assert.equal(claude.match(/^- Deploy yalnızca/gm).length, 1);

  const cfg = JSON.parse(fs.readFileSync(path.join(root, '.sdlc', 'config.json'), 'utf8'));
  assert.deepEqual(cfg.deploy, { host: null, user: 'deploy', service: 'web', port: 8080 });
  assert.equal(cfg.extra, 'korunmalı');
  assert.equal(cfg.name, 'Deneme');

  const before = new Map(['.gitignore', 'CLAUDE.md', '.sdlc/config.json'].map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]));
  const again = sdlc(root, 'init', '--upgrade');
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), { updated: [] });
  for (const [f, text] of before) assert.equal(fs.readFileSync(path.join(root, f), 'utf8'), text, f);
});

test('CLI init --upgrade: kullanıcının "- Deploy notları" satırı korunur', () => {
  const root = plan1Project();
  const claudePath = path.join(root, 'CLAUDE.md');
  const userLine = '- Deploy notları: önce taslak, sonra yayın; elle müdahale yok.';
  fs.appendFileSync(claudePath, `${userLine}\n`);
  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const claude = fs.readFileSync(claudePath, 'utf8').split('\n');
  assert.ok(claude.includes(userLine), 'kullanıcı satırı silinmiş');
  assert.ok(claude.some((l) => l.startsWith('- Deploy yalnızca `sdlc deploy`')), 'yönetilen kural güncellenmemiş');
  assert.equal(claude.filter((l) => l.startsWith('- Deploy yalnızca')).length, 1, 'yönetilen kural çoğaldı');
  assert.ok(!claude.some((l) => l.includes('Deploy henüz kurulu değil')), 'eski deploy satırı kaldırılmadı');
});

test('CLI init --upgrade: yalnız hazır projede ve cr/ ya da brd/ branch\'inde çalışır', () => {
  const notReady = makeTempRepo({ sdlc: false });
  const nr = sdlc(notReady, 'init', '--upgrade');
  assert.equal(nr.status, 1);
  assert.match(nr.stderr, /hazır değil|init/);

  const root = plan1Project();
  git(root, 'checkout', 'main');
  const main = sdlc(root, 'init', '--upgrade');
  assert.equal(main.status, 1);
  assert.match(main.stderr, /cr\/|brd\//);

  git(root, 'checkout', '-b', 'brd/002-upgrade');
  const brd = sdlc(root, 'init', '--upgrade');
  assert.equal(brd.status, 0, brd.stderr);
  assert.ok(JSON.parse(brd.stdout).updated.includes('.gitignore'));
});

const DESIGN_RULE_1 = '- Ön yüz değişiklikleri docs/design/tasarim.md, docs/design/kurallar.md ve docs/design/ornekler/ altındaki onaylı örneklere birebir uyar; kullanıcı açıkça istemedikçe mevcut görünüm değiştirilmez.';
const DESIGN_RULE_2 = '- Görünüm veya kullanım hakkındaki her geri bildirim sdlc:ui-design ile tasarım dosyalarına işlenir.';
const DESIGN_UPGRADE_FILES = [
  '.sdlc/config.json',
  'CLAUDE.md',
  'docs/analysis/cr/_SABLON.md',
  'docs/design/kurallar.md',
  'docs/design/ornekler/.gitkeep',
  'docs/design/tasarim.md',
];

// Plan 2 ile kurulmuş proje: tasarım dosyaları, CLAUDE.md tasarım bloğu/satırları,
// config frontendPaths ve CR şablonu tasarım onayı satırı yok.
function stripDesignAdditions(root) {
  fs.rmSync(path.join(root, 'docs', 'design'), { recursive: true, force: true });

  const claudePath = path.join(root, 'CLAUDE.md');
  const lines = fs.readFileSync(claudePath, 'utf8').split('\n');
  const i = lines.indexOf('## Tasarım kuralları');
  assert.ok(i >= 0, 'şablonda tasarım bloğu yok');
  assert.equal(lines[i + 2], '@docs/design/kurallar.md');
  lines.splice(i, 4);
  const kept = lines.filter((l) => !l.startsWith('- Ön yüz değişiklikleri') && !l.startsWith('- Görünüm veya kullanım'));
  fs.writeFileSync(claudePath, kept.join('\n'));

  const cfgPath = path.join(root, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  delete cfg.frontendPaths;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

  const crPath = path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md');
  const cr = fs.readFileSync(crPath, 'utf8').replace(/^Tasarım onayı:[^\r\n]*(?:\r?\n|$)/m, '');
  fs.writeFileSync(crPath, cr);
}

function plan2Project() {
  const root = makeTempRepo({ sdlc: false });
  initProject(root, { name: 'Deneme', testCommand: 'npm test' });
  stripDesignAdditions(root);
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'plan 2 hali');
  git(root, 'checkout', '-b', 'cr/001-upgrade');
  return root;
}

test('CLI init --upgrade: tasarım dosyaları, CLAUDE.md, CR şablonu ve frontendPaths eklenir; idempotent', () => {
  const root = plan2Project();
  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).updated.sort(), [...DESIGN_UPGRADE_FILES].sort());

  const tasarim = fs.readFileSync(path.join(root, 'docs', 'design', 'tasarim.md'), 'utf8');
  assert.equal(parseDesign(tasarim).exists, false, 'kopyalanan tasarim.md şablon olmalı');
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'design', 'ornekler', '.gitkeep'), 'utf8'), '');

  const claude = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
  assert.ok(claude.indexOf('## Tasarım kuralları') > claude.indexOf('@docs/sdlc/lessons.md'), 'blok derslerden sonra olmalı');
  assert.match(claude, /^@docs\/design\/kurallar\.md$/m);
  const lines = claude.split('\n');
  assert.equal(lines.indexOf(DESIGN_RULE_2) - 1, lines.indexOf(DESIGN_RULE_1), 'iki kural bitişik ve sırayla olmalı');
  assert.equal(lines.findLastIndex((l) => l.startsWith('- ')), lines.indexOf(DESIGN_RULE_2), 'kurallar son madde olmalı');

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, '.sdlc', 'config.json'), 'utf8')).frontendPaths, []);
  assert.equal(readDesignApproval(fs.readFileSync(path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md'), 'utf8')), 'Gerekmiyor');

  const snapshot = new Map(DESIGN_UPGRADE_FILES.map((f) => [f, fs.readFileSync(path.join(root, ...f.split('/')), 'utf8')]));
  const again = sdlc(root, 'init', '--upgrade');
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), { updated: [] });
  for (const [f, text] of snapshot) assert.equal(fs.readFileSync(path.join(root, ...f.split('/')), 'utf8'), text, f);
});

test('CLI init --upgrade: mevcut frontendPaths ve kullanıcı tasarım dosyası korunur', () => {
  const root = plan2Project();
  const cfgPath = path.join(root, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.frontendPaths = ['web/'];
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

  fs.mkdirSync(path.join(root, 'docs', 'design'), { recursive: true });
  const tasarimPath = path.join(root, 'docs', 'design', 'tasarim.md');
  const own = '# Bizim tasarım\n\nKaynak: Mevcut koddan çıkarıldı\nDurum: Taslak\n\nÖzel içerik korunmalı.\n';
  fs.writeFileSync(tasarimPath, own);

  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const updated = JSON.parse(r.stdout).updated;
  assert.ok(!updated.includes('docs/design/tasarim.md'), 'kullanıcı tasarım dosyası ezilmemeli');
  assert.ok(!updated.includes('.sdlc/config.json'), 'mevcut frontendPaths değiştirilmemeli');
  assert.equal(fs.readFileSync(tasarimPath, 'utf8'), own);
  assert.deepEqual(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).frontendPaths, ['web/']);
  assert.equal(parseDesign(own).exists, true);
});

test('CLI init --upgrade: Durum satırı olmayan özel CR şablonu atlanır, config yine yükseltilir', () => {
  const root = plan2Project();
  const crPath = path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md');
  const custom = '# Özel CR şablonu\n\nAmaç: ekibin kendi şablonu, Durum satırı yok.\n';
  fs.writeFileSync(crPath, custom);

  const cfgPath = path.join(root, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  delete cfg.deploy;
  delete cfg.frontendPaths;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const updated = JSON.parse(r.stdout).updated;
  assert.ok(updated.includes('.sdlc/config.json'), 'config adımı CR şablonundan önce çalışmalı');
  assert.ok(!updated.includes('docs/analysis/cr/_SABLON.md'), 'CR şablonu updated listesine girmemeli');
  assert.equal(fs.readFileSync(crPath, 'utf8'), custom, 'CR şablonu değişmemeli');

  const next = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  assert.deepEqual(next.frontendPaths, []);
  assert.deepEqual(next.deploy, { host: null, user: 'deploy', service: 'web', port: 8080 });

  const again = sdlc(root, 'init', '--upgrade');
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout), { updated: [] });
});

test('CLI init --upgrade: CRLF CR şablonunda Tasarım onayı satırı CRLF ile eklenir', () => {
  const root = plan2Project();
  const crPath = path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md');
  fs.writeFileSync(crPath, fs.readFileSync(crPath, 'utf8').replace(/\r?\n/g, '\r\n'));

  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).updated.includes('docs/analysis/cr/_SABLON.md'));
  const cr = fs.readFileSync(crPath, 'utf8');
  assert.ok(cr.includes('Durum: Taslak\r\nTasarım onayı: Gerekmiyor\r\n'), 'satır Durum altına CRLF ile eklenmeli');
  assert.ok(!/(^|[^\r])\n/.test(cr), 'tek başına LF kalmamalı');
});

test("CLI init --upgrade: lessons satırı olmayan CLAUDE.md'de tasarım bloğu dosya sonuna eklenir", () => {
  const root = plan2Project();
  const claudePath = path.join(root, 'CLAUDE.md');
  const kept = fs
    .readFileSync(claudePath, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '@docs/sdlc/lessons.md');
  fs.writeFileSync(claudePath, kept.join('\n'));

  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const claude = fs.readFileSync(claudePath, 'utf8');
  assert.ok(!claude.includes('@docs/sdlc/lessons.md'));
  assert.ok(claude.trimEnd().endsWith('@docs/design/kurallar.md'), 'blok dosya sonunda olmalı');
  const lines = claude.split('\n');
  const header = lines.indexOf('## Tasarım kuralları');
  assert.ok(header >= 0, 'tasarım bloğu başlığı yok');
  assert.ok(lines.findLastIndex((l) => l.startsWith('- ')) < header, 'blok çalışma kurallarından sonra olmalı');
});

test('CLI init --upgrade: CRLF CLAUDE.md satır sonlarını korur', () => {
  const root = plan2Project();
  const claudePath = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(claudePath, fs.readFileSync(claudePath, 'utf8').replace(/\n/g, '\r\n'));

  const r = sdlc(root, 'init', '--upgrade');
  assert.equal(r.status, 0, r.stderr);
  const claude = fs.readFileSync(claudePath, 'utf8');
  assert.ok(claude.includes('## Tasarım kuralları\r\n'), 'blok başlığı CRLF ile bitmeli');
  assert.ok(claude.includes('@docs/design/kurallar.md\r\n'), 'kural referansı CRLF ile bitmeli');
  assert.ok(claude.includes(`${DESIGN_RULE_1}\r\n`), 'birinci kural CRLF ile bitmeli');
  assert.ok(claude.includes(`${DESIGN_RULE_2}\r\n`), 'ikinci kural CRLF ile bitmeli');
  assert.ok(!/(^|[^\r])\n/.test(claude), 'tek başına LF kalmamalı');
});

const BUGFIX_RULE = '- Yazılım hataları için `sdlc:bugfix` kullanılır; çözüm ekranı veya kullanım sürecini değiştirmiyorsa analiz onayı beklenmez, birleştirme için kullanıcıya sorulur.';
const BF_TEMPLATE = 'docs/analysis/bf/_SABLON.md';

// BF şablonu ve bugfix çalışma kuralı olmayan eski proje.
function oldProjectWithoutBugfix() {
  const root = tmp();
  initProject(root, { name: 'p', testCommand: 'npm test' });
  fs.rmSync(path.join(root, ...BF_TEMPLATE.split('/')));
  const claudePath = path.join(root, 'CLAUDE.md');
  const kept = fs.readFileSync(claudePath, 'utf8').split('\n').filter((l) => !l.startsWith('- Yazılım hataları için `sdlc:bugfix`'));
  fs.writeFileSync(claudePath, kept.join('\n'));
  return root;
}

test('upgradeProject: eksik BF şablonunu ve bugfix kuralını ekler; ikinci çalıştırmada değişmez', () => {
  const root = oldProjectWithoutBugfix();
  const bfPath = path.join(root, ...BF_TEMPLATE.split('/'));
  const claudePath = path.join(root, 'CLAUDE.md');
  assert.equal(fs.existsSync(bfPath), false);

  const r = upgradeProject(root);
  assert.deepEqual(r.updated.sort(), [BF_TEMPLATE, 'CLAUDE.md'].sort());
  assert.match(fs.readFileSync(bfPath, 'utf8'), /^# BF-\{\{NNN\}\} — \{\{BASLIK\}\}$/m);
  const lines = fs.readFileSync(claudePath, 'utf8').split('\n');
  assert.ok(lines.includes(BUGFIX_RULE), 'bugfix kuralı eklenmemiş');
  assert.equal(lines.findLastIndex((l) => l.startsWith('- ')), lines.indexOf(BUGFIX_RULE), 'kural son madde olmalı');

  const bfText = fs.readFileSync(bfPath, 'utf8');
  const claudeText = fs.readFileSync(claudePath, 'utf8');
  const again = upgradeProject(root);
  assert.ok(!again.updated.includes(BF_TEMPLATE), 'ikinci çalıştırma BF şablonunu güncellememeli');
  assert.ok(!again.updated.includes('CLAUDE.md'), 'ikinci çalıştırma CLAUDE.md\'yi güncellememeli');
  assert.equal(fs.readFileSync(bfPath, 'utf8'), bfText);
  assert.equal(fs.readFileSync(claudePath, 'utf8'), claudeText);
});

test("upgradeProject: CRLF CLAUDE.md'ye bugfix kuralını CRLF ile ekler", () => {
  const root = oldProjectWithoutBugfix();
  const claudePath = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(claudePath, fs.readFileSync(claudePath, 'utf8').replace(/\n/g, '\r\n'));

  const r = upgradeProject(root);
  assert.ok(r.updated.includes('CLAUDE.md'));
  const claude = fs.readFileSync(claudePath, 'utf8');
  assert.ok(claude.includes(`${BUGFIX_RULE}\r\n`), 'satır CRLF ile eklenmeli');
  assert.ok(!/(^|[^\r])\n/.test(claude), 'tek başına LF kalmamalı');
});

test('upgradeProject: var olan değiştirilmiş BF şablonuna dokunmaz', () => {
  const root = oldProjectWithoutBugfix();
  const bfPath = path.join(root, ...BF_TEMPLATE.split('/'));
  const custom = '# Özel BF şablonu\n\nEkibin kendi şablonu korunmalı.\n';
  fs.writeFileSync(bfPath, custom);

  const r = upgradeProject(root);
  assert.ok(!r.updated.includes(BF_TEMPLATE), 'mevcut BF şablonu güncellenmemeli');
  assert.equal(fs.readFileSync(bfPath, 'utf8'), custom);
});

test('upgradeProject: sdlc:bugfix geçen düzenlenmiş satır varken kural çoğaltılmaz', () => {
  const root = oldProjectWithoutBugfix();
  const claudePath = path.join(root, 'CLAUDE.md');
  const custom = '- Hatalar için sdlc:bugfix kullanılır (ekibin kendi cümlesi).';
  const lines = fs.readFileSync(claudePath, 'utf8').split('\n');
  lines.splice(lines.findLastIndex((l) => l.startsWith('- ')) + 1, 0, custom);
  fs.writeFileSync(claudePath, lines.join('\n'));

  const r = upgradeProject(root);
  assert.ok(!r.updated.includes('CLAUDE.md'), 'CLAUDE.md değişmemeli');
  const text = fs.readFileSync(claudePath, 'utf8');
  assert.equal((text.match(/sdlc:bugfix/g) || []).length, 1, 'ikinci bugfix satırı eklenmemeli');
  assert.ok(text.includes(custom), 'kullanıcı cümlesi korunmalı');
});

const BG_RULE = '- Arka planda çalışan her iş `sdlc bg` ile, süre sınırı (`--timeout`) ve mutlak yollu girdilerle (`--input`) başlatılır; Claude\'un yazdığı betikler hata olunca durur (`set -euo pipefail`) ve girdilerini başta denetler.';

// Arka plan işleri kuralı olmayan (kuraldan önce kurulmuş) proje.
function oldProjectWithoutBgRule() {
  const root = tmp();
  initProject(root, { name: 'p', testCommand: 'npm test' });
  const claudePath = path.join(root, 'CLAUDE.md');
  const kept = fs.readFileSync(claudePath, 'utf8').split('\n').filter((l) => !l.startsWith('- Arka planda çalışan her iş'));
  fs.writeFileSync(claudePath, kept.join('\n'));
  return root;
}

test('upgradeProject: eksik arka plan işleri kuralını ekler; ikinci çalıştırmada değişmez', () => {
  const root = oldProjectWithoutBgRule();
  const claudePath = path.join(root, 'CLAUDE.md');
  assert.ok(!fs.readFileSync(claudePath, 'utf8').includes('sdlc bg'), 'eski projede kural olmamalı');

  const r = upgradeProject(root);
  assert.deepEqual(r.updated, ['CLAUDE.md']);
  const lines = fs.readFileSync(claudePath, 'utf8').split('\n');
  assert.ok(lines.includes(BG_RULE), 'arka plan kuralı eklenmemiş');
  assert.equal(lines.findLastIndex((l) => l.startsWith('- ')), lines.indexOf(BG_RULE), 'kural son madde olmalı');

  const text = fs.readFileSync(claudePath, 'utf8');
  const again = upgradeProject(root);
  assert.deepEqual(again.updated, []);
  assert.equal(fs.readFileSync(claudePath, 'utf8'), text);
});

test("upgradeProject: CRLF CLAUDE.md'ye arka plan kuralını CRLF ile ekler", () => {
  const root = oldProjectWithoutBgRule();
  const claudePath = path.join(root, 'CLAUDE.md');
  fs.writeFileSync(claudePath, fs.readFileSync(claudePath, 'utf8').replace(/\n/g, '\r\n'));

  const r = upgradeProject(root);
  assert.ok(r.updated.includes('CLAUDE.md'));
  const claude = fs.readFileSync(claudePath, 'utf8');
  assert.ok(claude.includes(`${BG_RULE}\r\n`), 'satır CRLF ile eklenmeli');
  assert.ok(!/(^|[^\r])\n/.test(claude), 'tek başına LF kalmamalı');
});

test('upgradeProject: dosyada sdlc bg geçiyorsa arka plan kuralı eklenmez', () => {
  const root = oldProjectWithoutBgRule();
  const claudePath = path.join(root, 'CLAUDE.md');
  const custom = '- Arka plan işleri `sdlc bg` ile başlatılır (ekibin kendi cümlesi).';
  fs.appendFileSync(claudePath, `${custom}\n`);

  const r = upgradeProject(root);
  assert.ok(!r.updated.includes('CLAUDE.md'), 'CLAUDE.md değişmemeli');
  const text = fs.readFileSync(claudePath, 'utf8');
  assert.equal((text.match(/sdlc bg/g) || []).length, 1, 'ikinci arka plan satırı eklenmemeli');
  assert.ok(text.includes(custom), 'kullanıcı cümlesi korunmalı');
});
