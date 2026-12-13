import fs from 'node:fs';
import path from 'node:path';
import { APPROVED_STATUSES, WORK_KINDS, branchWorkDocName, findWorkDocForBranch, pickWorkDoc, readStatus, workItemFromBranch } from './analysis.mjs';
import { bfEditNeedsApprovalMsg, bfNotStartedMsg, userApprovalState } from './bugfix.mjs';
import { currentBranch, gitRun } from './git.mjs';

export const NO_CR_MSG = 'Kod değişikliği için önce bir CR, hata düzeltmesi için BF (yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-bf / sdlc new-brd).';
export const notApprovedMsg = (nnn, prefix = 'CR') =>
  `${prefix}-${nnn} analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor.`;

// İş kalemi dokümanını bir git ref'inden okur: { docPath, status, text }.
function fromRef(root, ref, kind, nnn, branch) {
  const dir = WORK_KINDS[kind].dir;
  const ls = gitRun(root, ['ls-tree', '--name-only', `${ref}:${dir}`]);
  const names = ls.ok ? ls.out.split(/\r?\n/).filter(Boolean) : [];
  const preferred = branchWorkDocName(branch, kind, nnn);
  const name = preferred !== null && names.includes(preferred) ? preferred : pickWorkDoc(names, kind, nnn);
  if (name === null) return { docPath: null, status: null, text: null };
  const show = gitRun(root, ['show', `${ref}:${dir}/${name}`]);
  const text = show.ok ? show.raw : null;
  return { docPath: path.join(root, ...dir.split('/'), name), status: text === null ? null : readStatus(text), text };
}

// Projenin (root) iş kalemi (CR, BRD veya BF) durumu:
// { branch, kind, prefix, number, docPath, status, userApproval }.
// İş kalemi branch'i değilse kind/prefix/number null; doküman bulunamazsa docPath/status null.
// userApproval yalnız BF'te dolar (gerekmedi / onaylandı / bekliyor), diğer türlerde null.
// branch verilmezse mevcut branch; ref verilirse doküman çalışma ağacı yerine o ref'ten okunur.
export function crState(root, { branch = currentBranch(root), ref = null } = {}) {
  const item = workItemFromBranch(branch);
  if (item === null) {
    return { branch, kind: null, prefix: null, number: null, docPath: null, status: null, userApproval: null };
  }
  const { kind, prefix, number } = item;
  let docPath = null;
  let status = null;
  let text = null;
  if (ref !== null) {
    ({ docPath, status, text } = fromRef(root, ref, kind, number, branch));
  } else {
    docPath = findWorkDocForBranch(root, kind, number, branch);
    if (docPath !== null) {
      try {
        text = fs.readFileSync(docPath, 'utf8');
        status = readStatus(text);
      } catch {
        text = null;
        status = null;
      }
    }
  }
  const userApproval = kind === 'bf' ? userApprovalState(text) : null;
  return { branch, kind, prefix, number, docPath, status, userApproval };
}

// Kod değişikliğine izin yoksa engelleme mesajı, varsa null.
export function approvalError(state) {
  if (state.number === null) return NO_CR_MSG;
  if (state.kind === 'bf') {
    if (state.status === 'Taslak') return bfNotStartedMsg(state.number);
    if (APPROVED_STATUSES.includes(state.status) && state.userApproval === 'bekliyor') {
      return bfEditNeedsApprovalMsg(state.number);
    }
  }
  if (state.status === null || !APPROVED_STATUSES.includes(state.status)) return notApprovedMsg(state.number, state.prefix ?? 'CR');
  return null;
}
