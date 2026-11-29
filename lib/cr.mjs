import fs from 'node:fs';
import path from 'node:path';
import { APPROVED_STATUSES, WORK_KINDS, findWorkDoc, pickWorkDoc, readStatus, workItemFromBranch } from './analysis.mjs';
import { currentBranch, gitRun } from './git.mjs';

export const NO_CR_MSG = 'Kod değişikliği için önce bir CR (ya da yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-brd).';
export const notApprovedMsg = (nnn, prefix = 'CR') =>
  `${prefix}-${nnn} analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor.`;

// İş kalemi dokümanını bir git ref'inden okur: { docPath, status }.
function fromRef(root, ref, kind, nnn) {
  const dir = WORK_KINDS[kind].dir;
  const ls = gitRun(root, ['ls-tree', '--name-only', `${ref}:${dir}`]);
  const name = ls.ok ? pickWorkDoc(ls.out.split(/\r?\n/).filter(Boolean), kind, nnn) : null;
  if (name === null) return { docPath: null, status: null };
  const show = gitRun(root, ['show', `${ref}:${dir}/${name}`]);
  return { docPath: path.join(root, ...dir.split('/'), name), status: show.ok ? readStatus(show.raw) : null };
}

// Projenin (root) iş kalemi (CR veya BRD) durumu: { branch, kind, prefix, number, docPath, status }.
// İş kalemi branch'i değilse kind/prefix/number null; doküman bulunamazsa docPath/status null.
// branch verilmezse mevcut branch; ref verilirse doküman çalışma ağacı yerine o ref'ten okunur.
export function crState(root, { branch = currentBranch(root), ref = null } = {}) {
  const item = workItemFromBranch(branch);
  if (item === null) return { branch, kind: null, prefix: null, number: null, docPath: null, status: null };
  const { kind, prefix, number } = item;
  if (ref !== null) return { branch, kind, prefix, number, ...fromRef(root, ref, kind, number) };
  const docPath = findWorkDoc(root, kind, number);
  let status = null;
  if (docPath !== null) {
    try {
      status = readStatus(fs.readFileSync(docPath, 'utf8'));
    } catch {
      status = null;
    }
  }
  return { branch, kind, prefix, number, docPath, status };
}

// Kod değişikliğine izin yoksa engelleme mesajı, varsa null.
export function approvalError(state) {
  if (state.number === null) return NO_CR_MSG;
  if (state.status === null || !APPROVED_STATUSES.includes(state.status)) return notApprovedMsg(state.number, state.prefix ?? 'CR');
  return null;
}
