import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { upsertIndexRow } from '../lib/analysis.mjs';

export function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} başarısız: ${r.stderr}`);
  return r.stdout;
}

export function makeTempRepo({ sdlc = true, branch = 'main' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-test-'));
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test Kullanici');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'README.md'), '# deneme\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'ilk commit');
  if (sdlc) {
    fs.mkdirSync(path.join(dir, '.sdlc'), { recursive: true });
    const config = {
      name: 'deneme',
      domain: null,
      testCommand: 'node -e ""',
      acceptanceCommand: null,
      testPaths: ['tests'],
      healthPath: '/',
    };
    fs.writeFileSync(path.join(dir, '.sdlc', 'config.json'), JSON.stringify(config, null, 2) + '\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-m', 'sdlc yapılandırması');
  }
  if (branch !== 'main') git(dir, 'checkout', '-b', branch);
  return dir;
}

export function runHook(script, input) {
  const r = spawnSync('node', [script], { input: JSON.stringify(input), encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function writeFileIn(dir, rel, text) {
  const file = path.join(dir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export function crDocText(prefix, title, status, acIds = ['AC-016-01']) {
  return [
    `# ${prefix} — ${title}`,
    '',
    `Durum: ${status}`,
    '',
    '## 8. Kabul kriterleri',
    '',
    ...acIds.map((id) => `- ${id}: Given bir, When iki, Then üç.`),
    '',
  ].join('\n');
}

export function addIndexRow(dir, id, title, status) {
  const rel = 'docs/analysis/INDEX.md';
  const before = fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8');
  writeFileIn(dir, rel, upsertIndexRow(before, { nnn: id, title, status, date: '2026-12-13' }));
}

// A'nın işi ana sürümde; B eski main'den ayrılmış. Sonra main B'ye birleştirilir. INDEX iki tarafta da
// değiştiği için birleşme çakışır; iki `| CR-016 |` satırıyla çözülür. Dönüşte dal cr/016-b, ağaç temiz.
export function bothDocsScenario(dir, { aStatus = 'Canlıda (dev)', bStatus = 'Onaylandı' } = {}) {
  writeFileIn(dir, 'docs/analysis/cr/CR-016-a.md', crDocText('CR-016', 'A İşi', aStatus, ['AC-016-01']));
  writeFileIn(dir, 'tests/a.test.js', '// AC-016-01\n');
  addIndexRow(dir, '016', 'A İşi', aStatus);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'a işi');
  const older = git(dir, 'rev-parse', 'HEAD~1').trim();
  git(dir, 'checkout', '-q', '-b', 'cr/016-b', older);
  writeFileIn(dir, 'docs/analysis/cr/CR-016-b.md', crDocText('CR-016', 'B İşi', bStatus, ['AC-016-01', 'AC-016-02']));
  writeFileIn(dir, 'tests/b.test.js', '// AC-016-01\n// AC-016-02\n');
  addIndexRow(dir, '016', 'B İşi', bStatus);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'b işi');
  mergeMainResolvingIndex(dir);
}

function mergeMainResolvingIndex(dir) {
  const r = spawnSync('git', ['merge', '--no-edit', 'main'], { cwd: dir, encoding: 'utf8' });
  // İki taraf da INDEX'e kendi satırını eklediğinde git bunları genelde kendisi birleştirir;
  // çakışırsa iki `| CR-016 |` satırıyla çözülür.
  if (r.status === 0) return;
  const indexRel = 'docs/analysis/INDEX.md';
  const unmerged = git(dir, 'diff', '--name-only', '--diff-filter=U').trim().split('\n');
  if (unmerged.length !== 1 || unmerged[0] !== indexRel) {
    throw new Error(`Beklenmeyen çakışma: ${unmerged.join(', ')}`);
  }
  const ours = git(dir, 'show', `HEAD:${indexRel}`);
  const theirs = git(dir, 'show', `main:${indexRel}`);
  const ourRow = ours.split('\n').find((l) => l.startsWith('| CR-016 |'));
  const lines = theirs.split('\n');
  const at = lines.findIndex((l) => l.startsWith('| CR-016 |'));
  lines.splice(at + 1, 0, ourRow);
  writeFileIn(dir, indexRel, lines.join('\n'));
  git(dir, 'add', indexRel);
  git(dir, 'commit', '-qm', 'main birleştirildi');
}
