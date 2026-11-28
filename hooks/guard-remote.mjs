import fs from 'node:fs';
import { parseCommandHeads } from '../lib/commands.mjs';
import { fromGitBashPath, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

const MSG = 'Bu projede sunucuya elle bağlanılmaz. Deploy yalnız sdlc deploy akışıyla yapılır; bu akış henüz kurulu değilse kullanıcıya bunu söyle ve deploy etme.';
const ALWAYS = new Set(['ssh', 'scp', 'sftp', 'mosh', 'sshpass', 'autossh'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const REMOTE_WORD = /\b(ssh|scp|sftp|rsync|mosh|sshpass|autossh)\b/;

// -c olmayan ve betik dosyası almayan kabuk, komutları stdin'den (boru/heredoc) okur.
const readsStdin = (h) => SHELLS.has(h.name) && !h.args.some((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a))
  && !h.args.some((a) => !/^[-<>]/.test(a));;

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block() {
  fs.writeSync(2, `${MSG}\n`);
  process.exit(2);
}

// Sürücü yolu yalnızca ters eğik çizgiyle (C:\) ayırt edilir; `h:/y` tek harfli bir uzak sunucu olabilir.
function rsyncRemote(args) {
  return args.some((a) => a === '-e' || a === '--rsh' || a.startsWith('--rsh=') || /^-[A-Za-z]*e$/.test(a)
    || /^rsync:\/\//.test(a)
    || (!a.startsWith('-') && /^[^\s/]+:/.test(a) && !/^[A-Za-z]:\\/.test(a)));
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

if (sdlcRootOf(toplevelOf(fromGitBashPath(input.cwd || process.cwd()))) === null) process.exit(0);

let heads;
try {
  heads = parseCommandHeads(command);
} catch {
  if (/\b(ssh|scp|sftp|rsync|mosh)\b/.test(command)) block();
  process.exit(0);
}
if (heads.some(readsStdin) && REMOTE_WORD.test(command)) block();
if (heads.some((h) => ALWAYS.has(h.name) || (h.name === 'rsync' && rsyncRemote(h.args)))) block();
process.exit(0);
