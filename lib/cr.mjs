import fs from 'node:fs';
import path from 'node:path';
import { APPROVED_STATUSES, crNumberFromBranch, findCrDoc, pickCrDoc, readStatus } from './analysis.mjs';
import { currentBranch, gitRun } from './git.mjs';

export const NO_CR_MSG = 'Kod değişikliği için önce bir CR açılmalı (sdlc new-cr).';
export const notApprovedMsg = (nnn) =>
  `CR-${nnn} analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor.`;

const CR_REL = 'docs/analysis/cr';

// CR dokümanını bir git ref'inden okur: { docPath, status }.
function fromRef(root, ref, nnn) {
  const ls = gitRun(root, ['ls-tree', '--name-only', `${ref}:${CR_REL}`]);
  const name = ls.ok ? pickCrDoc(ls.out.split(/\r?\n/).filter(Boolean), nnn) : null;
  if (name === null) return { docPath: null, status: null };
  const show = gitRun(root, ['show', `${ref}:${CR_REL}/${name}`]);
  return { docPath: path.join(root, ...CR_REL.split('/'), name), status: show.ok ? readStatus(show.raw) : null };
}

// Projenin (root) CR durumu: { branch, number, docPath, status }. number/docPath/status bulunamazsa null.
// branch verilmezse mevcut branch; ref verilirse doküman çalışma ağacı yerine o ref'ten okunur.
export function crState(root, { branch = currentBranch(root), ref = null } = {}) {
  const number = crNumberFromBranch(branch);
  if (number === null) return { branch, number, docPath: null, status: null };
  if (ref !== null) return { branch, number, ...fromRef(root, ref, number) };
  const docPath = findCrDoc(root, number);
  let status = null;
  if (docPath !== null) {
    try {
      status = readStatus(fs.readFileSync(docPath, 'utf8'));
    } catch {
      status = null;
    }
  }
  return { branch, number, docPath, status };
}

// Kod değişikliğine izin yoksa engelleme mesajı, varsa null.
export function approvalError(state) {
  if (state.number === null) return NO_CR_MSG;
  if (state.status === null || !APPROVED_STATUSES.includes(state.status)) return notApprovedMsg(state.number);
  return null;
}
