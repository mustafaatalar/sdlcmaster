import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, git } from './helpers.mjs';
import { crState, approvalError, NO_CR_MSG } from '../lib/cr.mjs';
import { bfNotStartedMsg, bfEditNeedsApprovalMsg } from '../lib/bugfix.mjs';

function doc(root, nnn, status) {
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `CR-${nnn}-a.md`), `# CR\n\nDurum: ${status}\n`);
}

function bfDoc(root, nnn, { status = 'Geliştirmede', approval = 'Gerekmiyor', approver = null } = {}) {
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  const lines = [`# BF-${nnn}`, '', `Durum: ${status}`, `Kullanıcı onayı: ${approval}`];
  if (approver !== null) lines.push(`Onaylayan: ${approver}`);
  fs.writeFileSync(path.join(dir, `BF-${nnn}-a.md`), lines.join('\n') + '\n');
}

test('crState: main, CR branch (çalışma ağacı) ve ref üzerinden', () => {
  const root = makeTempRepo();
  assert.deepEqual(crState(root), {
    branch: 'main', kind: null, prefix: null, number: null, docPath: null, status: null, userApproval: null,
  });
  assert.equal(approvalError(crState(root)), NO_CR_MSG);
  git(root, 'checkout', '-b', 'cr/001-a');
  assert.equal(crState(root).docPath, null);
  doc(root, '001', 'Taslak');
  const s = crState(root);
  assert.equal(s.number, '001');
  assert.equal(s.status, 'Taslak');
  assert.equal(s.docPath, path.join(root, 'docs', 'analysis', 'cr', 'CR-001-a.md'));
  assert.match(approvalError(s), /CR-001 analizi henüz onaylanmadı/);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'taslak');
  git(root, 'checkout', '-b', 'cr/002-b', 'main');
  doc(root, '002', 'Onaylandı');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'onay');
  git(root, 'checkout', 'cr/001-a');
  const other = crState(root, { branch: 'cr/002-b', ref: 'refs/heads/cr/002-b' });
  assert.equal(other.status, 'Onaylandı');
  assert.equal(approvalError(other), null);
  assert.equal(crState(root, { branch: 'cr/002-b', ref: 'refs/heads/yok' }).status, null);
});

test('crState: BF dalında userApproval çalışma ağacından ve ref\'ten okunur', () => {
  const root = makeTempRepo({ branch: 'bf/012-toplam' });
  bfDoc(root, '012', { approval: 'Gerekiyor' });
  const s = crState(root);
  assert.equal(s.kind, 'bf');
  assert.equal(s.prefix, 'BF');
  assert.equal(s.number, '012');
  assert.equal(s.status, 'Geliştirmede');
  assert.equal(s.userApproval, 'bekliyor');

  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'bf');
  git(root, 'checkout', 'main');
  const ref = crState(root, { branch: 'bf/012-toplam', ref: 'refs/heads/bf/012-toplam' });
  assert.equal(ref.status, 'Geliştirmede');
  assert.equal(ref.userApproval, 'bekliyor');
});

test('crState: CR ve BRD\'de userApproval null', () => {
  const crRoot = makeTempRepo({ branch: 'cr/001-a' });
  doc(crRoot, '001', 'Taslak');
  assert.equal(crState(crRoot).userApproval, null);

  const brdRoot = makeTempRepo({ branch: 'brd/001-a' });
  const dir = path.join(brdRoot, 'docs', 'analysis', 'brd');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BRD-001-a.md'), '# BRD\n\nDurum: Taslak\n');
  assert.equal(crState(brdRoot).userApproval, null);
});

test('crState: kişi kodlu dal doğru dokümanı bulur (016 ≠ 016ma)', () => {
  const root = makeTempRepo({ branch: 'cr/016ma-indirim' });
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CR-016-a.md'), '# CR-016\n\nDurum: Onaylandı\n');
  fs.writeFileSync(path.join(dir, 'CR-016ma-indirim.md'), '# CR-016ma\n\nDurum: Taslak\n');

  const s = crState(root);
  assert.equal(s.number, '016ma');
  assert.equal(s.docPath, path.join(dir, 'CR-016ma-indirim.md'));
  assert.equal(s.status, 'Taslak');

  git(root, 'add', '-A');
  git(root, 'commit', '-qm', '016ma');
  git(root, 'checkout', 'main');
  const fromRef = crState(root, { branch: 'cr/016ma-indirim', ref: 'refs/heads/cr/016ma-indirim' });
  assert.equal(fromRef.number, '016ma');
  assert.equal(fromRef.docPath, path.join(dir, 'CR-016ma-indirim.md'));
  assert.equal(fromRef.status, 'Taslak');
});

test('crState: eski kimlikli dal kişi kodlu dokümanı seçmez', () => {
  const root = makeTempRepo({ branch: 'cr/016-indirim' });
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CR-016ma-indirim.md'), '# CR-016ma\n\nDurum: Taslak\n');
  const s = crState(root);
  assert.equal(s.number, '016');
  assert.equal(s.docPath, null);
  assert.equal(s.status, null);
});

test('approvalError: BF Taslak, bekliyor ve gerekmedi', () => {
  const base = { kind: 'bf', prefix: 'BF', number: '012' };
  assert.equal(approvalError({ ...base, status: 'Taslak', userApproval: 'gerekmedi' }), bfNotStartedMsg('012'));
  assert.equal(approvalError({ ...base, status: 'Taslak', userApproval: 'bekliyor' }), bfNotStartedMsg('012'));
  assert.equal(approvalError({ ...base, status: 'Geliştirmede', userApproval: 'bekliyor' }), bfEditNeedsApprovalMsg('012'));
  assert.equal(approvalError({ ...base, status: 'Geliştirmede', userApproval: 'gerekmedi' }), null);
  assert.equal(approvalError({ ...base, status: 'Onaylandı', userApproval: 'onaylandı' }), null);
});

test('crState/approvalError: BF\'te eksik veya tanınmayan onay satırı bekliyor sayılır', () => {
  const root = makeTempRepo({ branch: 'bf/012-x' });
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'BF-012-x.md');

  fs.writeFileSync(file, '# BF-012\n\nDurum: Geliştirmede\n');
  let s = crState(root);
  assert.equal(s.userApproval, 'bekliyor');
  assert.equal(approvalError(s), bfEditNeedsApprovalMsg('012'));

  fs.writeFileSync(file, '# BF-012\n\nDurum: Geliştirmede\nKullanıcı onayı: Gerekiyor (ekran değişiyor)\n');
  s = crState(root);
  assert.equal(s.userApproval, 'bekliyor');
  assert.equal(approvalError(s), bfEditNeedsApprovalMsg('012'));

  fs.writeFileSync(file, '# BF-012\n\nDurum: Geliştirmede\n**Kullanıcı onayı:** Gerekmiyor\n');
  assert.equal(crState(root).userApproval, 'bekliyor');
});
