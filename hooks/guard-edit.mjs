import fs from 'node:fs';
import path from 'node:path';
import { isDocsPath } from '../lib/git.mjs';
import { approvalError, crState } from '../lib/cr.mjs';
import { designGateError } from '../lib/design.mjs';
import { nearestExistingDir, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block(msg) {
  fs.writeSync(2, `${msg}\n`);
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
const WIN = process.platform === 'win32';
const nativeReal = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
};
const splitParts = (p) => p.split(WIN ? /[\\/]/ : '/');

// Yolu fiziksel olarak çözer: sembolik linkler (kırık olanlar dahil) ve `..` bileşenleri
// gerçek dizin üzerinden işlenir; var olmayan kuyruk sözcüksel eklenir.
function physicalResolve(input, cwd) {
  let cur;
  let queue;
  if (path.isAbsolute(input)) {
    cur = path.parse(input).root;
    queue = splitParts(input.slice(cur.length));
  } else {
    cur = nativeReal(path.resolve(cwd));
    queue = splitParts(input);
  }
  let hops = 0;
  while (queue.length > 0) {
    const c = queue.shift();
    if (c === '' || c === '.') continue;
    if (c === '..') {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, c);
    let st = null;
    try {
      st = fs.lstatSync(next);
    } catch {
      st = null;
    }
    if (st !== null && st.isSymbolicLink()) {
      if (++hops > 40) return next;
      let t;
      try {
        t = fs.readlinkSync(next);
      } catch {
        return next;
      }
      if (path.isAbsolute(t)) {
        cur = path.parse(t).root;
        queue = [...splitParts(t.slice(cur.length)), ...queue];
      } else {
        queue = [...splitParts(t), ...queue];
      }
      continue;
    }
    cur = next;
  }
  // Var olan en yakın atayı diskteki büyük/küçük harfle realpath'e çevir.
  const base = nearestExistingDir(cur);
  if (base === null) return cur;
  return path.join(nativeReal(base), path.relative(base, cur));
}

const rawTarget = WIN || /^[A-Za-z]:\\/.test(target) ? target.replace(/\\/g, '/') : target;
const absReal = physicalResolve(rawTarget, baseCwd);

const dir = nearestExistingDir(path.dirname(absReal));
if (dir === null) process.exit(0);
const toplevel = toplevelOf(dir);
if (sdlcRootOf(toplevel) === null) process.exit(0);

const rootReal = nativeReal(toplevel);
const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const rel = path.relative(fold(rootReal), fold(absReal)).replace(/\\/g, '/');
if (rel === '' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) process.exit(0);
if (rel === '.git' || rel.startsWith('.git/')) process.exit(0);
if (isDocsPath(rel)) process.exit(0);

const state = crState(toplevel);
const err = approvalError(state);
if (err !== null) block(err);
const designErr = designGateError(toplevel, rel, state);
if (designErr !== null) block(designErr);
process.exit(0);
