import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTempRepo, runHook, git } from './helpers.mjs';

const CLI = path.resolve('bin/sdlc.mjs');
const GUARD_EDIT = path.resolve('hooks/guard-edit.mjs');
const GUARD_COMMIT = path.resolve('hooks/guard-commit.mjs');

// Üst `node --test` sürecinin ortamı alt süreçteki `node --test` çalıştırmasını bozmasın.
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('NODE_TEST')) delete env[k];
  return env;
}

function sdlc(cwd, ...args) {
  const r = spawnSync('node', [CLI, ...args], { cwd, encoding: 'utf8', env: cleanEnv() });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function hookEnvGuard(fn) {
  const saved = {};
  for (const k of Object.keys(process.env)) {
    if (k.startsWith('NODE_TEST')) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  }
  try {
    return fn();
  } finally {
    Object.assign(process.env, saved);
  }
}

const editHook = (cwd, file) =>
  runHook(GUARD_EDIT, { cwd, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: file } });
const commitHook = (cwd, command) =>
  hookEnvGuard(() =>
    runHook(GUARD_COMMIT, { session_id: 's', cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }),
  );

function write(root, rel, content) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

test('uçtan uca: init -> CR -> onay -> commit -> ac-check -> merge', () => {
  const root = makeTempRepo({ sdlc: false });

  // init
  const init = sdlc(root, 'init', '--name', 'Deneme Projesi', '--test-command', 'node --test');
  assert.equal(init.code, 0, init.stderr);
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'cr/000-sdlc-kurulum');
  assert.match(git(root, 'log', '-1', '--format=%s'), /SDLC kurulumu/);

  // merge -> main'de yapılandırma var
  const m0 = sdlc(root, 'merge');
  assert.equal(m0.code, 0, m0.stderr);
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');
  assert.ok(fs.existsSync(path.join(root, '.sdlc', 'config.json')));

  // kişi kodu ayarlanır; yeni projede ilk analiz BRD'dir, mevcut sistem için baseline doldurulur
  git(root, 'config', 'sdlc.kod', 'ma');
  assert.match(sdlc(root, 'new-cr', '--title', 'Deneme').stderr, /henüz iş analizi yok/);
  write(root, 'docs/analysis/baseline/00-sistem-ozeti.md', '# Sistem Özeti\n\nMevcut sistem.\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'baseline');

  // yeni CR
  const nc = sdlc(root, 'new-cr', '--title', 'Deneme');
  assert.equal(nc.code, 0, nc.stderr);
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'cr/001ma-deneme');

  // onay öncesi kod engeli
  const src = path.join(root, 'src', 'a.js');
  const blocked = editHook(root, src);
  assert.equal(blocked.code, 2);
  assert.match(blocked.stderr, /CR-001ma analizi henüz onaylanmadı/);

  // onay
  const ap = sdlc(root, 'approve');
  assert.equal(ap.code, 0, ap.stderr);
  assert.equal(editHook(root, src).code, 0);

  // kod + test + kabul kriteri
  write(root, 'src/a.js', 'export const a = 1;\n');
  const docRel = 'docs/analysis/cr/CR-001ma-deneme.md';
  const docPath = path.join(root, ...docRel.split('/'));
  const doc = fs.readFileSync(docPath, 'utf8');
  fs.writeFileSync(
    docPath,
    doc.replace(/^- AC-NNN-01:.*$/m, '- AC-001ma-01: Given bir sayı, When a okunur, Then 1 döner.'),
  );
  write(
    root,
    'tests/a.test.mjs',
    "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { a } from '../src/a.js';\ntest('AC-001ma-01 a bir döner', () => assert.equal(a, 1));\n",
  );

  // testler başarılıyken commit izni
  assert.equal(commitHook(root, 'git add -A && git commit -m x').code, 0);

  // testler başarısızken engel
  write(root, 'tests/kirik.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('kırık', () => assert.equal(1, 2));\n");
  const failing = commitHook(root, 'git add -A && git commit -m x');
  assert.equal(failing.code, 2);
  assert.match(failing.stderr, /Testler başarısız/);
  fs.rmSync(path.join(root, 'tests', 'kirik.test.mjs'));

  // ac-check
  const ac = sdlc(root, 'ac-check');
  assert.equal(ac.code, 0, ac.stderr);
  assert.deepEqual(JSON.parse(ac.stdout), { kind: 'cr', required: ['AC-001ma-01'], missing: [] });

  // commit ve merge
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'feat: a');
  const m1 = sdlc(root, 'merge');
  assert.equal(m1.code, 0, m1.stderr);
  assert.equal(git(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');
  assert.match(git(root, 'log', '-1', '--format=%s'), /^Merge branch 'cr\/001ma-deneme' \(CR-001ma\)/);
  assert.ok(fs.existsSync(path.join(root, 'src', 'a.js')));
});
