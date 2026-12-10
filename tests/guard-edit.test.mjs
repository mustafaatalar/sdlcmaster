import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, runHook, git } from './helpers.mjs';
import { DESIGN_TEMPLATE_SENTENCE, DESIGN_NOT_APPROVED_MSG, SCREEN_NOT_APPROVED_MSG } from '../lib/design.mjs';
import { NO_CR_MSG, notApprovedMsg } from '../lib/cr.mjs';
import { bfEditNeedsApprovalMsg, bfNotStartedMsg, markStarted } from '../lib/bugfix.mjs';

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
function bfRepo({ status = 'Geliştirmede', approval = 'Gerekmiyor', approver = null, branch = 'bf/012-x' } = {}) {
  const root = makeTempRepo({ branch });
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  const lines = ['# BF-012', '', `Durum: ${status}`, `Kullanıcı onayı: ${approval}`];
  if (approver !== null) lines.push(`Onaylayan: ${approver}`);
  fs.writeFileSync(path.join(dir, 'BF-012-x.md'), lines.join('\n') + '\n');
  return root;
}

test('main üzerinde kod dosyası -> 2', () => {
  const root = makeTempRepo();
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${NO_CR_MSG}\n`);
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

test('Taslak BF -> 2 ve başlatılmadı mesajı; docs serbest', () => {
  const root = bfRepo({ status: 'Taslak' });
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfNotStartedMsg('012')}\n`);
  assert.equal(edit(root, path.join(root, 'docs', 'not.md')).code, 0);
});

test('bf-start (markStarted) sonrası BF kod düzenlemesi serbest', () => {
  const root = bfRepo({ status: 'Taslak' });
  const docPath = path.join(root, 'docs', 'analysis', 'bf', 'BF-012-x.md');
  fs.writeFileSync(docPath, markStarted(fs.readFileSync(docPath, 'utf8'), 'Ali', '2026-12-09'));
  assert.equal(edit(root, path.join(root, 'src', 'a.ts')).code, 0);
});

test('Gerekiyor + Onaylayan yok BF -> 2; onaylı BF -> 0', () => {
  const root = bfRepo({ approval: 'Gerekiyor' });
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);

  const approved = bfRepo({ approval: 'Gerekiyor', approver: 'Veli' });
  assert.equal(edit(approved, path.join(approved, 'src', 'a.ts')).code, 0);
});

test('tanınmayan Kullanıcı onayı değeri (ek açıklamalı) kod düzenlemesini engeller', () => {
  const root = bfRepo({ approval: 'Gerekiyor (ekran değişiyor)' });
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);
});

test('gövdedeki Onaylayan satırı onay sayılmaz', () => {
  const root = bfRepo({ approval: 'Gerekiyor' });
  fs.appendFileSync(path.join(root, 'docs', 'analysis', 'bf', 'BF-012-x.md'), '\n## 1. Belirti\nOnaylayan: Veli\n');
  const r = edit(root, path.join(root, 'src', 'a.ts'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);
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

const APPROVED_DESIGN = '# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Onaylandı\n';
const DRAFT_DESIGN = '# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Taslak\n';
const TEMPLATE_DESIGN = `# Tasarım\n\n${DESIGN_TEMPLATE_SENTENCE}\n`;

function writeDesignFile(root, text) {
  const p = path.join(root, 'docs', 'design', 'tasarim.md');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

function setFrontendPaths(root, value) {
  const file = path.join(root, '.sdlc', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.frontendPaths = value;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
}

// Onaylı CR'li repo; main'de onaylı tasarım, çalışma ağacında tasarım ve CR tasarım satırı isteğe bağlı.
function designCrRepo({ crStatus = 'Geliştirmede', design = null, designApproval = null, frontendPaths = ['web/'], mainDesign = null } = {}) {
  const root = makeTempRepo();
  setFrontendPaths(root, frontendPaths);
  if (mainDesign !== null) {
    writeDesignFile(root, mainDesign);
    git(root, 'add', '-A');
    git(root, 'commit', '-m', 'onaylı tasarım');
  }
  git(root, 'checkout', '-b', 'cr/001-x');
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  const approvalLine = designApproval === null ? '' : `Tasarım onayı: ${designApproval}\n`;
  fs.writeFileSync(path.join(dir, 'CR-001-x.md'), `# CR-001\n\nDurum: ${crStatus}\n${approvalLine}`);
  if (design !== null) writeDesignFile(root, design);
  return root;
}

test('tasarım yokken ön yüz dosyası -> 2 ve mesaj a birebir', () => {
  const root = designCrRepo();
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${DESIGN_NOT_APPROVED_MSG}\n`);
});

test('tasarım Taslak -> 2 (mesaj a)', () => {
  const root = designCrRepo({ design: DRAFT_DESIGN });
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${DESIGN_NOT_APPROVED_MSG}\n`);
});

test('tasarım Onaylandı -> 0', () => {
  const root = designCrRepo({ design: APPROVED_DESIGN });
  assert.equal(edit(root, path.join(root, 'web', 'a.html')).code, 0);
});

test('çalışma ağacında şablon, main üzerinde onaylı tasarım -> 0', () => {
  const root = designCrRepo({ mainDesign: APPROVED_DESIGN, design: TEMPLATE_DESIGN });
  assert.equal(edit(root, path.join(root, 'web', 'a.html')).code, 0);
});

test('onaylı tasarım, CR satırı Tasarım onayı: Bekliyor -> 2 (mesaj b)', () => {
  const root = designCrRepo({ design: APPROVED_DESIGN, designApproval: 'Bekliyor' });
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${SCREEN_NOT_APPROVED_MSG}\n`);
});

test('onaylı tasarım, CR satırı Tasarım onayı: Onaylandı -> 0', () => {
  const root = designCrRepo({ design: APPROVED_DESIGN, designApproval: 'Onaylandı' });
  assert.equal(edit(root, path.join(root, 'web', 'a.html')).code, 0);
});

test('önek dışı kod ve docs dosyası tasarım kapısına takılmaz', () => {
  const root = designCrRepo();
  assert.equal(edit(root, path.join(root, 'src', 'api.ts')).code, 0);
  assert.equal(edit(root, path.join(root, 'docs', 'design', 'ornekler', 'x.html')).code, 0);
});

test('frontendPaths boşken kapı çalışmaz', () => {
  const root = designCrRepo({ frontendPaths: [] });
  assert.equal(edit(root, path.join(root, 'web', 'a.html')).code, 0);
});

test('bozuk config: onaylı CR serbest, main analiz kapısına takılır', () => {
  const root = designCrRepo();
  fs.writeFileSync(path.join(root, '.sdlc', 'config.json'), '{');
  assert.equal(edit(root, path.join(root, 'web', 'a.html')).code, 0);
  git(root, 'checkout', 'main');
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${NO_CR_MSG}\n`);
});

test('Taslak CR -> analiz mesajı, tasarım mesajı değil', () => {
  const root = designCrRepo({ crStatus: 'Taslak' });
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${notApprovedMsg('001', 'CR')}\n`);
  assert.equal(r.stderr.includes(DESIGN_NOT_APPROVED_MSG), false);
});

test('ön yüz dışı addan sembolik link öneki atlatamaz (win32 dışında)', (t) => {
  if (process.platform === 'win32') return t.skip('sembolik link');
  const root = designCrRepo();
  fs.mkdirSync(path.join(root, 'web'), { recursive: true });
  fs.symlinkSync('web', path.join(root, 'link'));
  const r = edit(root, path.join(root, 'link', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${DESIGN_NOT_APPROVED_MSG}\n`);
});

test('BF dokümanında Tasarım onayı: Bekliyor ise örnek ekran kapısı uygulanır', () => {
  const root = bfRepo();
  setFrontendPaths(root, ['web/']);
  writeDesignFile(root, APPROVED_DESIGN);
  const docPath = path.join(root, 'docs', 'analysis', 'bf', 'BF-012-x.md');
  fs.writeFileSync(docPath, fs.readFileSync(docPath, 'utf8')
    .replace('Durum: Geliştirmede', 'Durum: Geliştirmede\nTasarım onayı: Bekliyor'));
  const r = edit(root, path.join(root, 'web', 'a.html'));
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${SCREEN_NOT_APPROVED_MSG}\n`);
});
