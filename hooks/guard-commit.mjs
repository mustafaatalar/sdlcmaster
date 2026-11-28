import fs from 'node:fs';
import { parseGitOps } from '../lib/commands.mjs';
import { findProjectRoot, loadConfig } from '../lib/config.mjs';
import { runCommand } from '../lib/run.mjs';
import {
  currentBranch, stagedFiles, trackedModifiedFiles, untrackedFiles, unpushedFiles, isDocsPath,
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

const cwd = input.cwd || process.cwd();
const root = findProjectRoot(cwd);
if (root === null) process.exit(0);

let config;
try {
  config = loadConfig(root);
} catch (e) {
  block(`SDLC ayar dosyası okunamadı: ${e.message}`);
}

const MAIN_MSG = "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur.";

let testResult = null;
function gate(what) {
  if (testResult === null) testResult = runCommand(config.testCommand, root);
  if (!testResult.ok) {
    const tail = testResult.output.trimEnd().split(/\r?\n/).slice(-40).join('\n');
    block(`Testler başarısız, ${what} engellendi.\n${tail}`);
  }
}

const allDocs = (files) => files.every(isDocsPath);

for (const { op } of ops) {
  if (op === 'commit' || op === 'merge') {
    const branch = currentBranch(cwd);
    if (branch === 'main' || branch === 'master') block(MAIN_MSG);
  }
  if (op === 'commit') {
    const files = new Set([...stagedFiles(cwd), ...trackedModifiedFiles(cwd), ...untrackedFiles(cwd)]);
    if (files.size > 0 && !allDocs([...files])) gate('commit');
  } else if (op === 'push') {
    const files = unpushedFiles(cwd);
    if (files.length > 0 && !allDocs(files)) gate('push');
  }
}
process.exit(0);
