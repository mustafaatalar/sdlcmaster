import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, git } from './helpers.mjs';
import { crState, approvalError, NO_CR_MSG } from '../lib/cr.mjs';

function doc(root, nnn, status) {
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `CR-${nnn}-a.md`), `# CR\n\nDurum: ${status}\n`);
}

test('crState: main, CR branch (çalışma ağacı) ve ref üzerinden', () => {
  const root = makeTempRepo();
  assert.deepEqual(crState(root), { branch: 'main', kind: null, prefix: null, number: null, docPath: null, status: null });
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
