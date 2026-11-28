import fs from 'node:fs';
import path from 'node:path';
import { parseGitOps } from '../lib/commands.mjs';
import { findProjectRoot, loadConfig } from '../lib/config.mjs';
import { runCommand } from '../lib/run.mjs';
import {
  gitRun, currentBranch, stagedFiles, trackedModifiedFiles, untrackedFiles, unpushedFiles, isDocsPath,
} from '../lib/git.mjs';

function block(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(2);
}

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
if (!input || typeof input !== 'object' || input.tool_name !== 'Bash') process.exit(0);
const command = input.tool_input && input.tool_input.command;
if (typeof command !== 'string') process.exit(0);

const ops = parseGitOps(command);
if (ops.length === 0) process.exit(0);

const baseCwd = input.cwd || process.cwd();
const MAIN_MSG = "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur.";

const norm = (p) => path.resolve(p).replace(/\\/g, '/');
const configs = new Map();
const testResults = new Map();

function getConfig(root) {
  if (!configs.has(root)) {
    try {
      configs.set(root, loadConfig(root));
    } catch (e) {
      block(`SDLC ayar dosyası okunamadı: ${e.message}`);
    }
  }
  return configs.get(root);
}

function gate(root, what) {
  if (!testResults.has(root)) testResults.set(root, runCommand(getConfig(root).testCommand, root));
  const r = testResults.get(root);
  if (!r.ok) {
    const tail = r.output.trimEnd().split(/\r?\n/).slice(-40).join('\n');
    block(`Testler başarısız, ${what} engellendi.\n${tail}`);
  }
}

function toplevelOf(dir) {
  // Var olmayan dizinde en yakın var olan atadan bakılır (mkdir && cd, başarısız cd).
  let d = path.resolve(dir);
  while (!fs.existsSync(d)) {
    const parent = path.dirname(d);
    if (parent === d) return null;
    d = parent;
  }
  const top = gitRun(d, ['rev-parse', '--show-toplevel']);
  return top.ok && top.out !== '' ? top.out : null;
}

function sdlcRootOf(toplevel) {
  if (toplevel === null) return null;
  const root = findProjectRoot(toplevel);
  return root !== null && norm(root) === norm(toplevel) ? toplevel : null;
}

// İşlemin gerçekten çalışabileceği SDLC proje kökleri. Zincirdeki bir dizin yoksa `cd`
// başarısız olur ve komut cwd'de kalır; bu durumda cwd'nin projesi de kapıdan geçirilir.
function sdlcRootsFor(op) {
  const roots = new Set();
  let cur = path.resolve(baseCwd);
  let missing = false;
  for (const d of op.dirs) {
    cur = path.resolve(cur, d);
    if (!fs.existsSync(cur)) missing = true;
  }
  const target = toplevelOf(cur);
  if (target !== null) {
    const r = sdlcRootOf(target);
    if (r !== null) roots.add(r);
  }
  if (missing || target === null) {
    const r = sdlcRootOf(toplevelOf(baseCwd));
    if (r !== null) roots.add(r);
  }
  return [...roots];
}

const allDocs = (files) => files.every(isDocsPath);

for (const op of ops) {
  for (const root of sdlcRootsFor(op)) {
    getConfig(root);
    if (op.op === 'commit' || op.op === 'merge') {
      const branch = currentBranch(root);
      if (branch === 'main' || branch === 'master') block(MAIN_MSG);
    }
    if (op.op === 'commit') {
      const files = new Set([...stagedFiles(root), ...trackedModifiedFiles(root), ...untrackedFiles(root)]);
      if (files.size > 0 && !allDocs([...files])) gate(root, 'commit');
    } else if (op.op === 'push') {
      const files = unpushedFiles(root);
      if (files.length > 0 && !allDocs(files)) gate(root, 'push');
    }
  }
}
process.exit(0);
