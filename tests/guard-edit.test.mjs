import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, runHook, git } from './helpers.mjs';

const HOOK = path.resolve('hooks/guard-edit.mjs');

function edit(cwd, file, tool = 'Write', key = 'file_path') {
  return runHook(HOOK, { cwd, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { [key]: file } });
}
function crRepo(status, branch = 'cr/001-x') {
  const root = makeTempRepo({ branch });
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CR-001-x.md'), `# CR-001\n\nDurum: ${status}\n`);
  return root;
}

test('main üzerinde kod dosyası -> 2', () => {
  const root = makeTempRepo();
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Kod değişikliği için önce bir CR \(ya da yeni projede BRD\) açılmalı \(sdlc new-cr \/ sdlc new-brd\)\./);
});

test('main üzerinde docs dosyası -> 0', () => {
  const root = makeTempRepo();
  assert.equal(edit(root, path.join(root, 'docs', 'sdlc', 'lessons.md')).code, 0);
});

test('main üzerinde var olmayan alt dizinde yeni dosya -> 2', () => {
  const root = makeTempRepo();
  assert.equal(edit(root, path.join(root, 'yeni', 'derin', 'a.ts')).code, 2);
});

test('Taslak CR -> 2 ve CR-001 mesajı', () => {
  const root = crRepo('Taslak');
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /CR-001 analizi henüz onaylanmadı\. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor\./);
});

test('Onaylandı ve Geliştirmede -> 0', () => {
  assert.equal(edit(crRepo('Onaylandı'), 'src/a.ts').code, 0);
  const root = crRepo('Geliştirmede');
  assert.equal(edit(root, path.join(root, 'src', 'a.ts')).code, 0);
});

test('CR dokümanı yok -> 2 (onaysız mesajı)', () => {
  const root = makeTempRepo({ branch: 'cr/007-y' });
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.match(r.stderr, /CR-007 analizi henüz onaylanmadı/);
});

test('Windows biçimli yol (yalnız win32) Taslak -> 2; POSIX ters eğik çizgili ad docs sayılmaz', () => {
  const root = crRepo('Taslak');
  if (process.platform === 'win32') {
    assert.equal(edit(root, path.join(root, 'src', 'a.ts').split(path.sep).join('\\')).code, 2);
  } else {
    assert.equal(edit(root, 'x\\..\\docs\\a.ts').code, 2);
  }
});

test('docs/../src/a.ts -> 2', () => {
  const root = crRepo('Taslak');
  assert.equal(edit(root, `${root}/docs/../src/a.ts`).code, 2);
});

test('sembolik link içinden .. fiziksel çözülür', () => {
  const root = crRepo('Taslak');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.symlinkSync(path.join(root, 'src'), path.join(root, 'docs', 's'));
  assert.equal(edit(root, `${root}/docs/s/../x.ts`).code, 2);
});

test('docs içindeki dosya sembolik linki src dosyasına -> 2', () => {
  const root = crRepo('Taslak');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'x');
  fs.symlinkSync('../../src/a.ts', path.join(root, 'docs', 'analysis', 'link.ts'));
  assert.equal(edit(root, path.join(root, 'docs', 'analysis', 'link.ts')).code, 2);
});

test('repo dışından link repo içi dosyaya (cwd dışarıda) -> 2', () => {
  const root = crRepo('Taslak');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'x');
  const out = fs.mkdtempSync(path.join(path.dirname(root), 'probe-'));
  fs.symlinkSync(path.join(root, 'src', 'a.ts'), path.join(out, 'f.ts'));
  assert.equal(edit(out, 'f.ts').code, 2);
});

test('kırık sembolik link (docs -> src/new.ts) -> 2', () => {
  const root = crRepo('Taslak');
  fs.symlinkSync('../../src/new.ts', path.join(root, 'docs', 'analysis', 'dang.ts'));
  assert.equal(edit(root, path.join(root, 'docs', 'analysis', 'dang.ts')).code, 2);
});

test('büyük/küçük harf farklı kök yolu -> 2', (t) => {
  const root = crRepo('Taslak');
  const up = path.join(path.dirname(root), path.basename(root).toUpperCase());
  if (!fs.existsSync(up)) return t.skip('dosya sistemi büyük/küçük harfe duyarlı');
  assert.equal(edit(root, path.join(up, 'src', 'a.ts')).code, 2);
});

test('göreli yol cwd köke göre çözülür', () => {
  const root = crRepo('Taslak');
  assert.equal(edit(root, 'src/a.ts').code, 2);
  assert.equal(edit(root, 'docs/x.md').code, 0);
});

test('SDLC olmayan repo -> 0', () => {
  const root = makeTempRepo({ sdlc: false });
  assert.equal(edit(root, path.join(root, 'src', 'a.ts')).code, 0);
});

test('kök dışı dosya -> 0', () => {
  const root = crRepo('Taslak');
  const other = makeTempRepo({ sdlc: false });
  assert.equal(edit(root, path.join(other, 'a.ts')).code, 0);
  assert.equal(edit(root, '../disari.ts').code, 0);
});

test('SDLC projesi içindeki SDLC olmayan iç içe repo -> 0', () => {
  const root = crRepo('Taslak');
  const inner = path.join(root, 'vendor', 'lib');
  fs.mkdirSync(inner, { recursive: true });
  git(inner, 'init', '-b', 'main');
  assert.equal(edit(root, path.join(inner, 'a.ts')).code, 0);
});

test('.git içi -> 0', () => {
  const root = crRepo('Taslak');
  assert.equal(edit(root, path.join(root, '.git', 'config')).code, 0);
});

test('NotebookEdit notebook_path kapıdan geçer', () => {
  const root = crRepo('Taslak');
  assert.equal(edit(root, path.join(root, 'n.ipynb'), 'NotebookEdit', 'notebook_path').code, 2);
  assert.equal(edit(root, path.join(root, 'docs', 'n.ipynb'), 'NotebookEdit', 'notebook_path').code, 0);
});

test('Edit/MultiEdit gate; bilinmeyen araç, yol yok, geçersiz stdin -> 0', () => {
  const root = makeTempRepo();
  assert.equal(edit(root, path.join(root, 'a.ts'), 'Edit').code, 2);
  assert.equal(edit(root, path.join(root, 'a.ts'), 'MultiEdit').code, 2);
  assert.equal(edit(root, path.join(root, 'a.ts'), 'Read').code, 0);
  assert.equal(runHook(HOOK, { cwd: root, tool_name: 'Write', tool_input: {} }).code, 0);
  assert.equal(runHook(HOOK, '').code, 0);
});
