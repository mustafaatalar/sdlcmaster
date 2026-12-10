import fs from 'node:fs';
import path from 'node:path';
import { parseGitOps } from '../lib/commands.mjs';
import { loadConfig } from '../lib/config.mjs';
import { fromGitBashPath, toplevelOf, sdlcRootOf } from '../lib/project.mjs';
import { runCommand } from '../lib/run.mjs';
import { approvalError, crState } from '../lib/cr.mjs';
import {
  currentBranch, gitRun, stagedFiles, trackedModifiedFiles, untrackedFiles, unpushedFiles, isDocsPath,
} from '../lib/git.mjs';

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block(msg) {
  fs.writeSync(2, `${msg}\n`);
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

const baseCwd = fromGitBashPath(input.cwd || process.cwd());
const PUSH_MAIN_MSG = "main'e doğrudan push yapılamaz; birleştirme 'sdlc merge' ile yapılır.";
const MAIN_MSG = "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/, brd/ veya bf/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur.";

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

// İşlemin çalışacağı dizin (zincirdeki cd'ler ve git -C değerleri uygulanmış) ve bu yoldaki bir
// dizinin var olmayıp olmadığı.
function opDir(op) {
  let cur = path.resolve(baseCwd);
  let missing = false;
  for (const d of op.dirs) {
    cur = path.resolve(cur, fromGitBashPath(d));
    if (!fs.existsSync(cur)) missing = true;
  }
  return { cur, missing };
}

// İşlemin gerçekten çalışabileceği SDLC proje kökleri. Zincirdeki bir dizin yoksa `cd`
// başarısız olur ve komut cwd'de kalır; bu durumda cwd'nin projesi de kapıdan geçirilir.
function sdlcRootsFor(op) {
  const roots = new Set();
  const { cur, missing } = opDir(op);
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

const MAIN_LIKE = { branch: 'main', ref: null };

// Zincirdeki checkout/switch sonrası etkin branch: { branch, ref } (ref: CR/BRD dokümanının okunacağı ref;
// null ise çalışma ağacı). Branch değişimi değilse (dosya geri yükleme) undefined. Çözülemeyen hedef
// (`-`, değişken, commit/etiket, ayrık HEAD) güvenlik için main sayılır.
function resolveSwitch(root, op) {
  const t = op.target;
  if (t === null) return MAIN_LIKE;
  if (op.create) return { branch: t, ref: null };
  if (gitRun(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${t}`]).ok) return { branch: t, ref: `refs/heads/${t}` };
  const remote = gitRun(root, ['for-each-ref', '--format=%(refname)', 'refs/remotes']).out
    .split(/\r?\n/).find((r) => r.split('/').slice(3).join('/') === t);
  if (remote) return { branch: t, ref: remote };
  if (fs.existsSync(path.resolve(opDir(op).cur, t))) return undefined;
  return MAIN_LIKE;
}

const allDocs = (files) => files.every(isDocsPath);
const isMain = (b) => b === 'main' || b === 'master';
const effective = new Map(); // kök -> zincirdeki son branch değişimi

for (const op of ops) {
  for (const root of sdlcRootsFor(op)) {
    if (op.op === 'switch') {
      const eff = resolveSwitch(root, op);
      if (eff !== undefined) effective.set(root, eff);
      continue;
    }
    getConfig(root);
    if (op.op === 'push' && op.toMain) block(PUSH_MAIN_MSG);
    const eff = effective.get(root) ?? { branch: currentBranch(root), ref: null };
    if ((op.op === 'commit' || op.op === 'merge') && isMain(eff.branch)) block(MAIN_MSG);
    if (op.op === 'commit') {
      const files = new Set([...stagedFiles(root), ...trackedModifiedFiles(root), ...untrackedFiles(root)]);
      if (files.size > 0 && !allDocs([...files])) {
        const err = approvalError(crState(root, eff));
        if (err !== null) block(err);
        gate(root, 'commit');
      }
    } else if (op.op === 'push') {
      const files = unpushedFiles(root);
      if (files.length > 0 && !allDocs(files)) gate(root, 'push');
    }
  }
}
process.exit(0);
