import fs from 'node:fs';
import path from 'node:path';
import { currentBranch, isDocsPath } from '../lib/git.mjs';
import { crNumberFromBranch, findCrDoc, readStatus, APPROVED_STATUSES } from '../lib/analysis.mjs';
import { nearestExistingDir, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

function block(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(2);
}

const TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
if (!input || typeof input !== 'object' || !TOOLS.has(input.tool_name)) process.exit(0);
const ti = input.tool_input;
if (!ti || typeof ti !== 'object') process.exit(0);
const target = typeof ti.file_path === 'string' && ti.file_path !== '' ? ti.file_path
  : typeof ti.notebook_path === 'string' && ti.notebook_path !== '' ? ti.notebook_path : null;
if (target === null) process.exit(0);

const baseCwd = typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : process.cwd();
// Ters eğik çizgili (Windows biçimli) yollar POSIX'te de ayraç sayılır.
const abs = path.resolve(baseCwd, target.replace(/\\/g, '/'));

const dir = nearestExistingDir(path.dirname(abs));
if (dir === null) process.exit(0);
const toplevel = toplevelOf(dir);
if (sdlcRootOf(toplevel) === null) process.exit(0);

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
};
// Var olan en yakın atayı realpath'e çevir, kalan kısmı ekle (macOS /var -> /private/var).
const realDir = real(dir);
const absReal = path.join(realDir, path.relative(dir, abs));
const rootReal = real(toplevel);
const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const rel = path.relative(fold(rootReal), fold(absReal)).replace(/\\/g, '/');
if (rel === '' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) process.exit(0);
if (rel === '.git' || rel.startsWith('.git/')) process.exit(0);
if (isDocsPath(rel)) process.exit(0);

const branch = currentBranch(toplevel);
const nnn = crNumberFromBranch(branch);
if (nnn === null) block('Kod değişikliği için önce bir CR açılmalı (sdlc new-cr).');

let status = null;
const doc = findCrDoc(toplevel, nnn);
if (doc !== null) {
  try {
    status = readStatus(fs.readFileSync(doc, 'utf8'));
  } catch {
    status = null;
  }
}
if (status === null || !APPROVED_STATUSES.includes(status)) {
  block(`CR-${nnn} analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor.`);
}
process.exit(0);
